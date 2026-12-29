import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IAgentGrantRepository } from "../repositories/agent-grant.repository.port.ts";
import type { IAgentKeyRepository } from "../repositories/agent-key.repository.port.ts";
import type { IAgentRepository } from "../repositories/agent.repository.port.ts";
import type { IConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { IConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { IGrantableToolRepository } from "../repositories/grantable-tool.repository.port.ts";
import type { IGrantableUpstreamRepository } from "../repositories/grantable-upstream.repository.port.ts";

export interface IAgentRepositories {
  agents: IAgentRepository;
  keys: IAgentKeyRepository;
  grants: IAgentGrantRepository;
  upstreams: IGrantableUpstreamRepository;
  tools: IGrantableToolRepository;
  configPublications: IConfigPublicationRepository;
  configChanges: IConfigChangeOutboxRepository;
}

export interface IAgentsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: IAgentRepositories) => Promise<T>,
  ): Promise<T>;
}
