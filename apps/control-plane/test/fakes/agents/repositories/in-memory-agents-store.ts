import type { IConfigChange } from "../../../../src/modules/agents/application/ports/repositories/config-change-outbox.repository.port.ts";
import type { AgentGrant } from "../../../../src/modules/agents/domain/entities/agent-grant.entity.ts";
import { AgentKey } from "../../../../src/modules/agents/domain/entities/agent-key.entity.ts";
import { Agent } from "../../../../src/modules/agents/domain/entities/agent.entity.ts";
import type { GrantableUpstreamKind } from "../../../../src/modules/agents/domain/enums/grantable-upstream-kind.enum.ts";
import type { AgentKeyHash } from "../../../../src/modules/agents/domain/value-objects/agent-key-hash.value-object.ts";
import type { ConfigPublicationReason } from "../../../../src/shared/domain/enums/config-publication-reasons.enum.ts";

export interface IStoredAgentKey {
  key: AgentKey;
  hash: AgentKeyHash;
}

export interface IStoredAgentGrant {
  grant: AgentGrant;
  upstreamName: string;
}

export interface IStoredGrantableUpstream {
  workspaceId: string;
  id: string;
  kind: GrantableUpstreamKind;
  name: string;
  archived: boolean;
}

export interface IStoredGrantableTool {
  upstreamId: string;
  name: string;
  archived: boolean;
}

export interface IStoredPublication {
  reason: ConfigPublicationReason;
  configVersion: bigint;
}

export interface IAgentsStoreSnapshot {
  agents: Map<string, Agent>;
  keys: IStoredAgentKey[];
  grants: IStoredAgentGrant[];
  configVersion: bigint;
  publications: IStoredPublication[];
  configChanges: IConfigChange[];
}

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
  keys: IStoredAgentKey[] = [];
  grants: IStoredAgentGrant[] = [];
  configVersion = 0n;
  publications: IStoredPublication[] = [];
  configChanges: IConfigChange[] = [];
  upstreams: IStoredGrantableUpstream[] = [];
  tools: IStoredGrantableTool[] = [];

  snapshot(): IAgentsStoreSnapshot {
    return {
      agents: new Map(this.agents),
      keys: [...this.keys],
      grants: [...this.grants],
      configVersion: this.configVersion,
      publications: [...this.publications],
      configChanges: [...this.configChanges],
    };
  }

  restore(snapshot: IAgentsStoreSnapshot): void {
    this.agents = new Map(snapshot.agents);
    this.keys = [...snapshot.keys];
    this.grants = [...snapshot.grants];
    this.configVersion = snapshot.configVersion;
    this.publications = [...snapshot.publications];
    this.configChanges = [...snapshot.configChanges];
  }

  isEmpty(): boolean {
    return (
      this.agents.size === 0 &&
      this.keys.length === 0 &&
      this.grants.length === 0 &&
      this.publications.length === 0 &&
      this.configChanges.length === 0
    );
  }
}
