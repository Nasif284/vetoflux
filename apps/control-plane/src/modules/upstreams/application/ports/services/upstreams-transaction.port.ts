import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { UpstreamGrantRepository } from "../repositories/upstream-grant.repository.port.ts";
import type { UpstreamCredentialRepository } from "../repositories/upstream-credential.repository.port.ts";
import type { UpstreamRepository } from "../repositories/upstream.repository.port.ts";

export interface UpstreamRepositories {
  upstreams: UpstreamRepository;
  credentials: UpstreamCredentialRepository;
  grants: UpstreamGrantRepository;
  configChanges: ConfigChangeOutboxRepository;
}

export interface UpstreamsTransaction {
  /** Runs `work` in one transaction with the workspace RLS context set; rolls back on a throw. */
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: UpstreamRepositories) => Promise<T>,
  ): Promise<T>;
}
