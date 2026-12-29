import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import { parseUpstreamId } from "../../upstreams/index.ts";
import { NEW_AGENT_LIMITS } from "../constants/agent-limits.ts";
import type {
  IAgentDetail,
  AgentDetailResponse,
  IAgentGrant,
  AgentKeyResponse,
  AgentKeyResponsePage,
  IAgentKeysPageData,
  IAgentKeySummary,
  AgentResponse,
  AgentResponsePage,
  IAgentsPageData,
  IAgentSummary,
  ICreateAgentInput,
  ICreateAgentKeyInput,
  CreateAgentKeyRequest,
  CreateAgentRequest,
  ICreatedAgentKey,
  CreatedAgentKeyResponse,
  GrantResponse,
  IRevokeAgentKeyInput,
  RevokeAgentKeyRequest,
  ISetAgentGrantInput,
  SetAgentGrantRequest,
  IUpdateAgentInput,
  UpdateAgentRequest,
} from "../interfaces/agents.interfaces.ts";
import { AGENT_ID_PATTERN } from "../validators/agent-id.schema.ts";

const KEY_ID_PATTERN = /^key_[0-9a-f-]{36}$/;

export function toAgentSummary(agent: AgentResponse): IAgentSummary {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    environment: agent.environment,
    status: agent.status,
    dailyBudgetMicros: agent.dailyBudgetMicros,
    sessionBudgetMicros: agent.sessionBudgetMicros,
    maxCallsPerDay: agent.maxCallsPerDay,
    maxCallsPerMinute: agent.maxCallsPerMinute,
    maxIdenticalCalls: agent.maxIdenticalCalls,
    loopWindowSeconds: agent.loopWindowSeconds,
    createdAt: agent.createdAt,
    archivedAt: agent.archivedAt,
    version: agent.version,
  };
}

export function toAgentKeySummary(key: AgentKeyResponse): IAgentKeySummary {
  return {
    id: key.id,
    keyPrefix: key.keyPrefix,
    mode: key.mode,
    state: key.state,
    createdAt: key.createdAt,
    lastUsedAt: key.lastUsedAt,
    expiresAt: key.expiresAt,
    revokedAt: key.revokedAt,
    revokeReason: key.revokeReason,
  };
}

function toAgentGrant(grant: GrantResponse): IAgentGrant {
  return {
    upstreamId: grant.upstreamId,
    upstreamName: grant.upstreamName,
    toolScope: grant.toolScope,
    allowedToolNames: grant.allowedToolNames,
    maxOutputTokens: grant.maxOutputTokens,
    updatedAt: grant.updatedAt,
  };
}

function agentUrl(workspaceId: string, agentId: string): string {
  if (!AGENT_ID_PATTERN.test(agentId)) {
    throw new Error("Invalid agent id");
  }
  return `/api/v1/workspaces/${workspaceId}/agents/${agentId}`;
}

function grantUrl(workspaceId: string, agentId: string, upstreamId: string): string {
  if (parseUpstreamId(upstreamId) === null) {
    throw new Error("Invalid upstream id");
  }
  return `${agentUrl(workspaceId, agentId)}/grants/${upstreamId}`;
}

export function createAgentsService(http: IHttpClient) {
  return {
    async listAgents(
      workspaceId: string,
      page: number,
      signal?: AbortSignal,
    ): Promise<IAgentsPageData> {
      const response = await http.request<AgentResponsePage>(
        `/api/v1/workspaces/${workspaceId}/agents?page=${String(page)}&limit=50`,
        { signal },
      );
      return { items: response.data.map(toAgentSummary), meta: response.meta };
    },
    async getAgent(
      workspaceId: string,
      agentId: string,
      signal?: AbortSignal,
    ): Promise<IAgentDetail> {
      const response = await http.request<AgentDetailResponse>(agentUrl(workspaceId, agentId), {
        signal,
      });
      return { ...toAgentSummary(response), grants: response.grants.map(toAgentGrant) };
    },
    async createAgent(workspaceId: string, input: ICreateAgentInput): Promise<IAgentSummary> {
      const body: CreateAgentRequest = { ...input, ...NEW_AGENT_LIMITS };
      const response = await http.request<AgentResponse>(
        `/api/v1/workspaces/${workspaceId}/agents`,
        { method: "POST", body },
      );
      return toAgentSummary(response);
    },
    async updateAgent(
      workspaceId: string,
      agentId: string,
      input: IUpdateAgentInput,
    ): Promise<IAgentSummary> {
      const body: UpdateAgentRequest = input;
      const response = await http.request<AgentResponse>(agentUrl(workspaceId, agentId), {
        method: "PATCH",
        body,
      });
      return toAgentSummary(response);
    },
    async archiveAgent(workspaceId: string, agentId: string): Promise<void> {
      await http.request<AgentResponse>(agentUrl(workspaceId, agentId), { method: "DELETE" });
    },
    async setAgentGrant(
      workspaceId: string,
      agentId: string,
      upstreamId: string,
      input: ISetAgentGrantInput,
    ): Promise<void> {
      const body: SetAgentGrantRequest = input;
      await http.request<GrantResponse>(grantUrl(workspaceId, agentId, upstreamId), {
        method: "PUT",
        body,
      });
    },
    async removeAgentGrant(
      workspaceId: string,
      agentId: string,
      upstreamId: string,
    ): Promise<void> {
      await http.request<undefined>(grantUrl(workspaceId, agentId, upstreamId), {
        method: "DELETE",
      });
    },
    async listAgentKeys(
      workspaceId: string,
      agentId: string,
      page: number,
      signal?: AbortSignal,
    ): Promise<IAgentKeysPageData> {
      const response = await http.request<AgentKeyResponsePage>(
        `${agentUrl(workspaceId, agentId)}/keys?page=${String(page)}&limit=50`,
        { signal },
      );
      return { items: response.data.map(toAgentKeySummary), meta: response.meta };
    },
    async createAgentKey(
      workspaceId: string,
      agentId: string,
      input: ICreateAgentKeyInput,
    ): Promise<ICreatedAgentKey> {
      const body: CreateAgentKeyRequest = {
        mode: input.mode,
        ...(input.expiresAt !== null ? { expiresAt: input.expiresAt } : {}),
      };
      const response = await http.request<CreatedAgentKeyResponse>(
        `${agentUrl(workspaceId, agentId)}/keys`,
        { method: "POST", body },
      );
      return { secret: response.secret, mode: response.mode, expiresAt: response.expiresAt };
    },
    async revokeAgentKey(workspaceId: string, input: IRevokeAgentKeyInput): Promise<void> {
      if (!KEY_ID_PATTERN.test(input.keyId)) {
        throw new Error("Invalid key id");
      }
      const body: RevokeAgentKeyRequest = { reason: input.reason };
      await http.request<AgentKeyResponse>(
        `/api/v1/workspaces/${workspaceId}/keys/${input.keyId}/revoke`,
        { method: "POST", body },
      );
    },
  };
}

export type AgentsService = ReturnType<typeof createAgentsService>;
