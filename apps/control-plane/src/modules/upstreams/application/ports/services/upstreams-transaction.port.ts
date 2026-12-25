import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { ConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { ToolChangeOutboxRepository } from "../repositories/tool-change-outbox.repository.port.ts";
import type { ToolRepository } from "../repositories/tool.repository.port.ts";
import type { UpstreamGrantRepository } from "../repositories/upstream-grant.repository.port.ts";
import type { UpstreamCredentialRepository } from "../repositories/upstream-credential.repository.port.ts";
import type { UpstreamRepository } from "../repositories/upstream.repository.port.ts";

export interface UpstreamRepositories {
  upstreams: UpstreamRepository;
  credentials: UpstreamCredentialRepository;
  grants: UpstreamGrantRepository;
  configPublications: ConfigPublicationRepository;
  configChanges: ConfigChangeOutboxRepository;
  tools: ToolRepository;
  toolChanges: ToolChangeOutboxRepository;
}

export interface UpstreamsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: UpstreamRepositories) => Promise<T>,
  ): Promise<T>;
}
