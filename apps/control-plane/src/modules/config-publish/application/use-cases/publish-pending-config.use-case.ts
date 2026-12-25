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
import type {
  ConfigStore,
  PointerTarget,
  StoredPointer,
} from "../ports/services/config-store.port.ts";
import type {
  CredentialResealer,
  ResealBinding,
} from "../ports/services/credential-resealer.port.ts";
import type {
  PublishPendingConfig,
  PublishPendingConfigInput,
  PublishPendingConfigResult,
} from "../ports/use-cases/publish-pending-config.use-case.port.ts";

// Security: larger bundles could fill the Redis that every gateway reads.
const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;

interface ResealedCredential {
  credential: SealedCredential | null;
  /** True when sealing failed for a reason that may pass, such as a key service that is down. */
  mayPassLater: boolean;
}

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
      return {
        outcome: "failed",
        workspaceId: claim.current.workspaceId,
        reason: reasonOf(error),
        error,
        waitedMs: this.#waitedMs(claim.current),
        storeReachable: !isUnavailable(error) || (await this.#store.isReachable()),
      };
    }
  }

  #waitedMs({ oldestPendingAt }: ClaimedWorkspace): number {
    return Math.max(0, this.#clock.now().getTime() - oldestPendingAt.getTime());
  }

  async #publish(
    claimed: ClaimedWorkspace,
    { queue, source }: ConfigPublishRepositories,
    deadline: number,
  ): Promise<PublishPendingConfigResult> {
    const { workspaceId, publicationId } = claimed;
    const snapshot = await source.snapshot(workspaceId);
    const version = snapshot.workspace.configVersion;
    if (!version.equals(claimed.newestPending)) {
      throw ConfigPublishErrors.snapshotOutOfStep();
    }
    const publishedAt = this.#clock.now();
    const selected = this.#rules.select(snapshot, publishedAt);
    // Security: revocations go first, so neither the pointer nor the bundle can hold them up.
    await this.#store.deleteKeyIndex(selected.inactiveKeyHashes);

    const current = await this.#store.current(workspaceId);
    if (current?.version.equals(version) === true && current.publicationId === publicationId) {
      this.#checkTimeLeft(deadline);
      await this.#finishEarlierRun(workspaceId, current, selected, publishedAt, queue);
      return { outcome: "already_published", workspaceId, version };
    }
    if (current !== null && !version.isHigherThan(current.version)) {
      // Security: after a database restore this version number can stand for other content.
      await queue.markFailed(workspaceId, PublicationErrors.REDIS_AHEAD);
      await queue.requestRepublish(workspaceId, current.version);
      return { outcome: "store_ahead", workspaceId, version };
    }

    const { bundle, unavailableUpstreamIds } = await this.#build(
      claimed,
      snapshot,
      selected,
      publishedAt,
    );
    await this.#write(workspaceId, bundle, deadline);
    await queue.markWritten(workspaceId, version, { hash: bundle.target.hash, publishedAt });
    await queue.markSuperseded(workspaceId, version);
    return {
      outcome: "published",
      workspaceId,
      version,
      unavailableUpstreamIds,
      waitedMs: this.#waitedMs(claimed),
    };
  }

  // An earlier run moved the pointer to this version and stopped before its commit.
  async #finishEarlierRun(
    workspaceId: WorkspaceId,
    { version, hash }: StoredPointer,
    selected: SelectedContent,
    publishedAt: Date,
    queue: ConfigPublishRepositories["queue"],
  ): Promise<void> {
    await this.#store.setKeyIndex(workspaceId, version, selected.activeKeys);
    await queue.markWritten(workspaceId, version, { hash, publishedAt });
    await queue.markSuperseded(workspaceId, version);
  }

  async #build(
    { publicationId }: ClaimedWorkspace,
    snapshot: ConfigSnapshot,
    selected: SelectedContent,
    publishedAt: Date,
  ): Promise<{ bundle: NewBundle; unavailableUpstreamIds: string[] }> {
    const { workspace } = snapshot;
    const resealed = await Promise.all(
      snapshot.upstreams.map((upstream) => this.#withCredential(workspace.id, upstream)),
    );
    const upstreams = resealed.map(({ upstream }) => upstream);
    const { bytes, hash } = this.#encoder.encode({
      workspace,
      publishedAt,
      agents: selected.agents,
      upstreams,
    });
    if (bytes.length > MAX_BUNDLE_BYTES) {
      throw ConfigPublishErrors.bundleTooLarge();
    }
    return {
      bundle: {
        target: {
          version: workspace.configVersion,
          hash,
          publicationId,
          needsRetry: resealed.some(({ mayPassLater }) => mayPassLater),
          publishedAt,
        },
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
  ): Promise<{ upstream: BundleUpstream; mayPassLater: boolean }> {
    if (!needsCredential) {
      const credentialState = CredentialStates.NONE;
      return {
        upstream: { ...upstream, credentialState, credential: null, credentialVersion: 0 },
        mayPassLater: false,
      };
    }
    const { credential, mayPassLater } =
      stored === null
        ? { credential: null, mayPassLater: false }
        : await this.#reseal(stored.sealed, {
            workspaceId,
            upstreamId: upstream.id,
            credentialVersion: stored.version,
          });
    const credentialState =
      credential === null ? CredentialStates.UNAVAILABLE : CredentialStates.SEALED;
    const credentialVersion = stored?.version ?? 0;
    return {
      upstream: { ...upstream, credentialState, credential, credentialVersion },
      mayPassLater,
    };
  }

  // Security: one bad credential blocks its own upstream, never the revocations of the workspace.
  async #reseal(sealed: SealedCredential, binding: ResealBinding): Promise<ResealedCredential> {
    try {
      return { credential: await this.#resealer.reseal(sealed, binding), mayPassLater: false };
    } catch {
      return { credential: null, mayPassLater: true };
    }
  }

  async #write(
    workspaceId: WorkspaceId,
    { target, bytes, activeKeys }: NewBundle,
    deadline: number,
  ): Promise<void> {
    this.#checkTimeLeft(deadline);
    try {
      await this.#store.writeBundle(workspaceId, target.version, bytes);
      this.#checkTimeLeft(deadline);
      await this.#store.setKeyIndex(workspaceId, target.version, activeKeys);
      this.#checkTimeLeft(deadline);
      if ((await this.#store.movePointer(workspaceId, target)) === "not_moved") {
        throw ConfigPublishErrors.pointerNotMoved();
      }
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
      const current = await this.#store.current(workspaceId);
      if (current?.version.equals(version) !== true) {
        await this.#store.deleteBundle(workspaceId, version);
      }
    } catch {
      // The caller reports the first error, and the next attempt writes this bundle again.
    }
  }
}

function isUnavailable(error: unknown): boolean {
  return error instanceof DomainError && error.code === ErrorCodes.DEPENDENCY_UNAVAILABLE;
}

function reasonOf(error: unknown): PublicationError {
  return isUnavailable(error)
    ? PublicationErrors.REDIS_UNAVAILABLE
    : PublicationErrors.BUILD_FAILED;
}
