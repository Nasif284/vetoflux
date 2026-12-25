import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../domain/enums/upstream-status.enum.ts";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { ListedToolState } from "../../../domain/services/tool-sync-plan.ts";
import { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import { ListedTools } from "../../../domain/value-objects/listed-tools.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import type { CurrentSealedCredential } from "../../ports/repositories/sealed-credential.repository.port.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { ConnectionRateLimiter } from "../../ports/services/connection-rate-limiter.port.ts";
import type { CredentialOpener } from "../../ports/services/credential-opener.port.ts";
import type { IdGenerator } from "../../ports/services/id-generator.port.ts";
import type { ToolFingerprinter } from "../../ports/services/tool-fingerprinter.port.ts";
import type {
  ToolsTransaction,
  ToolsTransactionRepositories,
} from "../../ports/services/tools-transaction.port.ts";
import type {
  McpTarget,
  UpstreamMcpClient,
} from "../../ports/services/upstream-mcp-client.port.ts";
import type {
  SyncUpstreamTools,
  SyncUpstreamToolsInput,
  SyncUpstreamToolsResult,
} from "../../ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import { checkedUpstreamId } from "../checked-upstream-id.ts";
import { applyToolSync } from "./apply-tool-sync.ts";

interface SyncScope {
  workspaceId: WorkspaceId;
  userId: UserId;
}

interface SyncSource {
  upstream: Upstream;
  target: McpTarget;
  credential: CurrentSealedCredential | null;
}

export interface SyncUpstreamToolsDeps {
  transaction: ToolsTransaction;
  rateLimiter: ConnectionRateLimiter;
  opener: CredentialOpener;
  client: UpstreamMcpClient;
  fingerprinter: ToolFingerprinter;
  ids: IdGenerator;
  clock: Clock;
}

function targetOf(upstream: Upstream): McpTarget {
  const { baseUrl, transport, authHeaderName } = upstream;
  if (upstream.kind !== UpstreamKinds.MCP_REMOTE || baseUrl === null || transport === null) {
    throw UpstreamsErrors.syncNotSupported();
  }
  return { baseUrl, transport, authHeaderName };
}

async function isUnchangedSince(
  repositories: ToolsTransactionRepositories,
  source: SyncSource,
  upstream: Upstream,
): Promise<boolean> {
  const credential = await repositories.credentials.currentFor(upstream.id);
  return (
    upstream.version === source.upstream.version &&
    (credential?.version ?? null) === (source.credential?.version ?? null) &&
    // Security: a sync that finished in the meantime is newer, so this list must not undo it.
    upstream.lastSyncedAt?.getTime() === source.upstream.lastSyncedAt?.getTime()
  );
}

export class SyncUpstreamToolsUseCase implements SyncUpstreamTools {
  readonly #deps: SyncUpstreamToolsDeps;

  constructor(deps: SyncUpstreamToolsDeps) {
    this.#deps = deps;
  }

  async execute(input: SyncUpstreamToolsInput): Promise<SyncUpstreamToolsResult> {
    const upstreamId = checkedUpstreamId(input.upstreamId);
    const scope = { workspaceId: input.workspaceId, userId: input.userId };
    const { allowed, retryAfterSeconds } = await this.#deps.rateLimiter.hit(scope.workspaceId);
    if (!allowed) {
      throw UpstreamsErrors.connectionRateLimited(retryAfterSeconds);
    }

    const source = await this.#loadSource(scope, upstreamId);
    const credential = await this.#openCredential(scope, source);
    const answer = await this.#deps.client.listTools(source.target, credential);
    if (answer.outcome === "failed") {
      await this.#recordFailure(scope, source, answer.failure);
      throw UpstreamsErrors.upstreamSyncFailed(answer.failure);
    }
    const listed = await this.#checkedTools(scope, source, answer.tools);
    const saved = await this.#save(scope, source, listed);
    return { ...saved, toolCount: listed.length, durationMs: answer.durationMs };
  }

  #loadSource(scope: SyncScope, upstreamId: UpstreamId): Promise<SyncSource> {
    return this.#deps.transaction.asWorkspace(scope, async (repositories) => {
      const upstream = await repositories.upstreams.findById(scope.workspaceId, upstreamId);
      if (upstream === null || upstream.isArchived()) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      const target = targetOf(upstream);
      if (upstream.status === UpstreamStatuses.DISABLED) {
        throw UpstreamsErrors.upstreamDisabled();
      }
      const credential = await repositories.sealedCredentials.currentFor(upstreamId);
      // Security: a move between the two reads would send the new credential to the old URL.
      const latest = await repositories.upstreams.findById(scope.workspaceId, upstreamId);
      if (latest?.version !== upstream.version) {
        throw UpstreamsErrors.upstreamChangedDuringSync();
      }
      return { upstream, target, credential };
    });
  }

  async #openCredential(
    scope: SyncScope,
    { upstream, credential }: SyncSource,
  ): Promise<UpstreamCredential | null> {
    if (upstream.authType === AuthTypes.NONE) {
      return null;
    }
    // Security: never call an upstream without the credential it is configured to need.
    if (credential === null) {
      throw UpstreamsErrors.credentialUnavailable();
    }
    const binding = CredentialBinding.create({
      workspaceId: scope.workspaceId,
      upstreamId: upstream.id,
      version: credential.version,
    });
    return this.#deps.opener.open(credential.sealed, binding, upstream.authType);
  }

  async #checkedTools(
    scope: SyncScope,
    source: SyncSource,
    raw: readonly unknown[],
  ): Promise<ListedToolState[]> {
    try {
      return ListedTools.create(raw).definitions.map((definition) => ({
        definition,
        hashes: this.#deps.fingerprinter.fingerprint(definition),
      }));
    } catch (error) {
      // Any other error is ours, so it says nothing about the upstream.
      if (isDomainError(error) && error.code === ErrorCodes.UPSTREAM_INVALID_RESPONSE) {
        await this.#recordFailure(scope, source, UpstreamSyncFailures.INVALID_RESPONSE);
      }
      throw error;
    }
  }

  #recordFailure(
    scope: SyncScope,
    source: SyncSource,
    failure: UpstreamSyncFailure,
  ): Promise<void> {
    return this.#deps.transaction.asWorkspace(scope, async (repositories) => {
      const { workspaceId } = scope;
      const upstream = await repositories.upstreams.findForUpdate(workspaceId, source.upstream.id);
      // The failure belongs to an old URL, credential or sync, so it says nothing about the new one.
      if (upstream === null || !(await isUnchangedSince(repositories, source, upstream))) {
        return;
      }
      await repositories.upstreams.markSyncResult(workspaceId, upstream.id, {
        outcome: "failed",
        failure,
      });
    });
  }

  #save(
    scope: SyncScope,
    source: SyncSource,
    listed: readonly ListedToolState[],
  ): Promise<Omit<SyncUpstreamToolsResult, "toolCount" | "durationMs">> {
    const { workspaceId } = scope;
    return this.#deps.transaction.asWorkspace(scope, async (repositories) => {
      const upstream = await repositories.upstreams.findForUpdate(workspaceId, source.upstream.id);
      if (upstream === null || upstream.isArchived()) {
        throw UpstreamsErrors.upstreamNotFound();
      }
      // Security: a list from an old URL, credential or sync must not change this upstream's tools.
      if (!(await isUnchangedSince(repositories, source, upstream))) {
        throw UpstreamsErrors.upstreamChangedDuringSync();
      }
      const syncedAt = this.#deps.clock.now();
      const counts = await applyToolSync(repositories, {
        workspaceId,
        upstream,
        listed,
        ids: this.#deps.ids,
        now: syncedAt,
      });
      return { ...counts, syncedAt };
    });
  }
}
