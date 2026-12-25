import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { AgentGrantRepository } from "../repositories/agent-grant.repository.port.ts";
import type { AgentKeyRepository } from "../repositories/agent-key.repository.port.ts";
import type { AgentRepository } from "../repositories/agent.repository.port.ts";
import type { ConfigChangeOutboxRepository } from "../repositories/config-change-outbox.repository.port.ts";
import type { ConfigPublicationRepository } from "../repositories/config-publication.repository.port.ts";
import type { GrantableToolRepository } from "../repositories/grantable-tool.repository.port.ts";
import type { GrantableUpstreamRepository } from "../repositories/grantable-upstream.repository.port.ts";

export interface AgentRepositories {
  agents: AgentRepository;
  keys: AgentKeyRepository;
  grants: AgentGrantRepository;
  upstreams: GrantableUpstreamRepository;
  tools: GrantableToolRepository;
  configPublications: ConfigPublicationRepository;
  configChanges: ConfigChangeOutboxRepository;
}

export interface AgentsTransaction {
  asWorkspace<T>(
    scope: { workspaceId: WorkspaceId; userId: UserId },
    work: (repositories: AgentRepositories) => Promise<T>,
  ): Promise<T>;
}
