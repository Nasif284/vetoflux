import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { IToolChangeOutboxRepository } from "../repositories/tool-change-outbox.repository.port.ts";
import type { IToolRepository } from "../repositories/tool.repository.port.ts";
import type { IUpstreamGrantRepository } from "../repositories/upstream-grant.repository.port.ts";
import type { IUpstreamCredentialRepository } from "../repositories/upstream-credential.repository.port.ts";
import type { IUpstreamRepository } from "../repositories/upstream.repository.port.ts";

export interface IUpstreamRepositories {
  upstreams: IUpstreamRepository;
  credentials: IUpstreamCredentialRepository;
  grants: IUpstreamGrantRepository;
  configPublications: IConfigPublicationRepository;
  configChanges: IConfigChangeOutboxRepository;
  tools: IToolRepository;
  toolChanges: IToolChangeOutboxRepository;
}

export interface IUpstreamsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IUpstreamRepositories) => Promise<T>,
  ): Promise<T>;
}
