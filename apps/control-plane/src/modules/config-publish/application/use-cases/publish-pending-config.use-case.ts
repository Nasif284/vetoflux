import { DomainError, ErrorCodes } from "@vetoflux/errors";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialStates } from "../../domain/enums/credential-state.enum.ts";
import {
  PublicationErrors,
  type PublicationError,
} from "../../domain/enums/publication-error.enum.ts";
import { ConfigPublishErrors } from "../../domain/errors/config-publish.errors.ts";
import type {
  BundleContentRules,
  KeyIndexEntry,
  SelectedContent,
} from "../../domain/services/bundle-content-rules.ts";
import type { BundleUpstream } from "../../domain/value-objects/bundle-content.value-object.ts";
import type {
  ConfigSnapshot,
  SealedCredential,
  SnapshotUpstream,
} from "../../domain/value-objects/config-snapshot.value-object.ts";
import type { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import type { ClaimedWorkspace } from "../ports/repositories/publication-queue.repository.port.ts";
import type { BundleEncoder } from "../ports/services/bundle-encoder.port.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type {
  ConfigPublishRepositories,
  ConfigPublishTransaction,
} from "../ports/services/config-publish-transaction.port.ts";
import type { ConfigStore, PointerTarget } from "../ports/services/config-store.port.ts";
import type {
  CredentialResealer,
  ResealBinding,
} from "../ports/services/credential-resealer.port.ts";
import type {
  PublishPendingConfig,
  PublishPendingConfigInput,
  PublishPendingConfigResult,
} from "../ports/use-cases/publish-pending-config.use-case.port.ts";

interface NewBundle {
  target: PointerTarget;
  bytes: Uint8Array;
  activeKeys: readonly KeyIndexEntry[];
}

export class PublishPendingConfigUseCase implements PublishPendingConfig {
  readonly #transaction: ConfigPublishTransaction;
  readonly #store: ConfigStore;
  readonly #resealer: CredentialResealer;
  readonly #encoder: BundleEncoder;
  readonly #rules: BundleContentRules;
  readonly #clock: Clock;
  readonly #writeBudgetMs: number;

  constructor(deps: {
    transaction: ConfigPublishTransaction;
    store: ConfigStore;
    resealer: CredentialResealer;
    encoder: BundleEncoder;
    rules: BundleContentRules;
    clock: Clock;
    /** No store write starts later than this, and no clean-up later than twice this. */
    writeBudgetMs: number;
  }) {
    this.#transaction = deps.transaction;
    this.#store = deps.store;
    this.#resealer = deps.resealer;
    this.#encoder = deps.encoder;
    this.#rules = deps.rules;
    this.#clock = deps.clock;
    this.#writeBudgetMs = deps.writeBudgetMs;
  }

  async execute(input: PublishPendingConfigInput): Promise<PublishPendingConfigResult> {
    const deadline = this.#clock.now().getTime() + this.#writeBudgetMs;
    const claim: { current: ClaimedWorkspace | null } = { current: null };
    try {
      return await this.#transaction.run(async (repositories) => {
        claim.current = await repositories.queue.claimNextWorkspace({ skip: input.skip });
        return claim.current === null
          ? { outcome: "nothing_due" }
          : await this.#publish(claim.current, repositories, deadline);
      });
    } catch (error) {
      if (claim.current === null) {
        throw error;
      }
      const { workspaceId } = claim.current;
      return { outcome: "failed", workspaceId, reason: reasonOf(error), error };
    }
  }

  async #publish(
    claimed: ClaimedWorkspace,
    { queue, source }: ConfigPublishRepositories,
    deadline: number,
  ): Promise<PublishPendingConfigResult> {
    const { workspaceId } = claimed;
    const snapshot = await source.snapshot(workspaceId);
    const version = snapshot.workspace.configVersion;
    if (!version.equals(claimed.newestPending)) {
      throw ConfigPublishErrors.snapshotOutOfStep();
    }
    const current = await this.#store.currentVersion(workspaceId);
    if (current?.isHigherThan(version) === true) {
      await queue.markFailed(workspaceId, PublicationErrors.REDIS_AHEAD);
      return { outcome: "store_ahead", workspaceId, version };
    }

    const publishedAt = this.#clock.now();
    const selected = this.#rules.select(snapshot, publishedAt);
    // Security: revocations go first, so they never wait for a bundle that fails to build.
    await this.#store.deleteKeyIndex(selected.inactiveKeyHashes);

    if (current?.equals(version) === true) {
      this.#checkTimeLeft(deadline);
      await this.#finishEarlierRun(workspaceId, version, selected, publishedAt, queue);
      return { outcome: "already_published", workspaceId, version };
    }

    const { bundle, unavailableUpstreamIds } = await this.#build(snapshot, selected, publishedAt);
    const previous = await this.#write(workspaceId, bundle, deadline);
    const previousBundleKept = previous !== null && !(await this.#expire(workspaceId, previous));
    await queue.markWritten(workspaceId, version, { hash: bundle.target.hash, publishedAt });
    await queue.markSuperseded(workspaceId, version);
    return {
      outcome: "published",
      workspaceId,
      version,
      unavailableUpstreamIds,
      previousBundleKept,
    };
  }

  // An earlier run moved the pointer to this version and stopped before its commit.
  async #finishEarlierRun(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    selected: SelectedContent,
    publishedAt: Date,
    queue: ConfigPublishRepositories["queue"],
  ): Promise<void> {
    const hash = await this.#store.currentHash(workspaceId);
    if (hash === null) {
      throw ConfigPublishErrors.storeStateInvalid();
    }
    await this.#store.setKeyIndex(workspaceId, version, selected.activeKeys);
    await queue.markWritten(workspaceId, version, { hash, publishedAt });
    await queue.markSuperseded(workspaceId, version);
  }

  async #build(
    snapshot: ConfigSnapshot,
    selected: SelectedContent,
    publishedAt: Date,
  ): Promise<{ bundle: NewBundle; unavailableUpstreamIds: string[] }> {
    const { workspace } = snapshot;
    const upstreams = await Promise.all(
      snapshot.upstreams.map((upstream) => this.#withCredential(workspace.id, upstream)),
    );
    const { bytes, hash } = this.#encoder.encode({
      workspace,
      publishedAt,
      agents: selected.agents,
      upstreams,
    });
    return {
      bundle: {
        target: { version: workspace.configVersion, hash, publishedAt },
        bytes,
        activeKeys: selected.activeKeys,
      },
      unavailableUpstreamIds: upstreams
        .filter((upstream) => upstream.credentialState === CredentialStates.UNAVAILABLE)
        .map((upstream) => upstream.id),
    };
  }

  async #withCredential(
    workspaceId: WorkspaceId,
    { needsCredential, credential: stored, ...upstream }: SnapshotUpstream,
  ): Promise<BundleUpstream> {
    if (!needsCredential) {
      const credentialState = CredentialStates.NONE;
      return { ...upstream, credentialState, credential: null, credentialVersion: 0 };
    }
    const credential =
      stored === null
        ? null
        : await this.#reseal(stored.sealed, {
            workspaceId,
            upstreamId: upstream.id,
            credentialVersion: stored.version,
          });
    return {
      ...upstream,
      credentialState: credential === null ? CredentialStates.UNAVAILABLE : CredentialStates.SEALED,
      credential,
      credentialVersion: stored?.version ?? 0,
    };
  }

  // Security: one bad credential blocks its own upstream, never the revocations of the workspace.
  async #reseal(
    sealed: SealedCredential,
    binding: ResealBinding,
  ): Promise<SealedCredential | null> {
    try {
      return await this.#resealer.reseal(sealed, binding);
    } catch {
      return null;
    }
  }

  async #write(
    workspaceId: WorkspaceId,
    { target, bytes, activeKeys }: NewBundle,
    deadline: number,
  ): Promise<ConfigVersion | null> {
    this.#checkTimeLeft(deadline);
    try {
      await this.#store.writeBundle(workspaceId, target.version, bytes);
      this.#checkTimeLeft(deadline);
      await this.#store.setKeyIndex(workspaceId, target.version, activeKeys);
      this.#checkTimeLeft(deadline);
      const move = await this.#store.movePointer(workspaceId, target);
      if (move.outcome === "not_moved") {
        throw ConfigPublishErrors.pointerNotMoved();
      }
      return move.previous;
    } catch (error) {
      // Security: past this time the lock may be gone, and the bundle another publisher's.
      if (this.#clock.now().getTime() <= deadline + this.#writeBudgetMs) {
        await this.#discardBundle(workspaceId, target.version);
      }
      throw error;
    }
  }

  // Security: writing after the workspace lock is gone could undo a newer publisher's revocation.
  #checkTimeLeft(deadline: number): void {
    if (this.#clock.now().getTime() > deadline) {
      throw ConfigPublishErrors.publishTooSlow();
    }
  }

  async #discardBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void> {
    try {
      // A pointer move that timed out may still have happened; then gateways need this bundle.
      const current = await this.#store.currentVersion(workspaceId);
      if (current?.equals(version) !== true) {
        await this.#store.deleteBundle(workspaceId, version);
      }
    } catch {
      // The caller reports the first error, and the next attempt writes this bundle again.
    }
  }

  async #expire(workspaceId: WorkspaceId, version: ConfigVersion): Promise<boolean> {
    try {
      await this.#store.expireBundle(workspaceId, version);
      return true;
    } catch {
      return false;
    }
  }
}

function reasonOf(error: unknown): PublicationError {
  return error instanceof DomainError && error.code === ErrorCodes.DEPENDENCY_UNAVAILABLE
    ? PublicationErrors.REDIS_UNAVAILABLE
    : PublicationErrors.BUILD_FAILED;
}
