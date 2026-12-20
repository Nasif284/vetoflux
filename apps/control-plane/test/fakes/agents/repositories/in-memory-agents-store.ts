import type { ConfigChange } from "../../../../src/modules/agents/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { AgentGrant } from "../../../../src/modules/agents/domain/entities/agent-grant.entity.ts";
import { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import { Agent } from "../../../../src/modules/agents/domain/entities/agent.entity.ts";
import type { GrantableUpstreamKind } from "../../../../src/modules/agents/domain/enums/grantable-upstream-kind.enum.ts";
import type { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";

export interface StoredAgentKey {
  key: AgentKey;
  hash: AgentKeyHash;
}

export interface StoredAgentGrant {
  grant: AgentGrant;
  upstreamName: string;
}

/** An upstream as the agents module sees it through the cross-module lock function. */
export interface StoredGrantableUpstream {
  workspaceId: string;
  id: string;
  kind: GrantableUpstreamKind;
  name: string;
  archived: boolean;
}

export interface AgentsStoreSnapshot {
  agents: Map<string, Agent>;
  keys: StoredAgentKey[];
  grants: StoredAgentGrant[];
  configChanges: ConfigChange[];
}

/** A detached copy, so a use case changing an entity never changes the stored one. */
export function copyAgent(agent: Agent): Agent {
  return Agent.restore({
    id: agent.id,
    workspaceId: agent.workspaceId,
    name: agent.name,
    description: agent.description,
    environment: agent.environment,
    status: agent.status,
    limits: agent.limits,
    createdBy: agent.createdBy,
    updatedBy: agent.updatedBy,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    archivedAt: agent.archivedAt,
    version: agent.version,
  });
}

/** A detached copy, so revoking a returned key never changes the stored one. */
export function copyAgentKey(key: AgentKey): AgentKey {
  return AgentKey.restore({
    id: key.id,
    workspaceId: key.workspaceId,
    agentId: key.agentId,
    mode: key.mode,
    prefix: key.prefix,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    revokedAt: key.revokedAt,
    revokedBy: key.revokedBy,
    revokeReason: key.revokeReason,
    createdBy: key.createdBy,
    createdAt: key.createdAt,
  });
}

export class InMemoryAgentsStore {
  agents = new Map<string, Agent>();
  keys: StoredAgentKey[] = [];
  grants: StoredAgentGrant[] = [];
  configChanges: ConfigChange[] = [];
  // Seed data owned by the upstreams module: never rolled back and not counted by isEmpty.
  upstreams: StoredGrantableUpstream[] = [];

  snapshot(): AgentsStoreSnapshot {
    return {
      agents: new Map(this.agents),
      keys: [...this.keys],
      grants: [...this.grants],
      configChanges: [...this.configChanges],
    };
  }

  restore(snapshot: AgentsStoreSnapshot): void {
    this.agents = new Map(snapshot.agents);
    this.keys = [...snapshot.keys];
    this.grants = [...snapshot.grants];
    this.configChanges = [...snapshot.configChanges];
  }

  isEmpty(): boolean {
    return (
      this.agents.size === 0 &&
      this.keys.length === 0 &&
      this.grants.length === 0 &&
      this.configChanges.length === 0
    );
  }
}
