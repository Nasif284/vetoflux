import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  AgentKeySummary,
  CreateAgentKeyResult,
} from "../../../application/ports/use-cases/create-agent-key.use-case.port.ts";
import type { ListAgentKeysResult } from "../../../application/ports/use-cases/list-agent-keys.use-case.port.ts";
import { toPublicAgentId } from "../ids/agent-id.ts";
import { toPublicAgentKeyId } from "../ids/agent-key-id.ts";
import type { AgentKeyResponse } from "../schemas/agent-key.response.ts";
import type { CreatedAgentKeyResponse } from "../schemas/created-agent-key.response.ts";

export function toAgentKeyResponse(summary: AgentKeySummary): AgentKeyResponse {
  return {
    id: toPublicAgentKeyId(summary.id),
    agentId: toPublicAgentId(summary.agentId),
    mode: summary.mode,
    keyPrefix: summary.keyPrefix,
    expiresAt: summary.expiresAt?.toISOString() ?? null,
    lastUsedAt: summary.lastUsedAt?.toISOString() ?? null,
    revokedAt: summary.revokedAt?.toISOString() ?? null,
    revokeReason: summary.revokeReason,
    createdAt: summary.createdAt.toISOString(),
    state: summary.state,
  };
}

export function toAgentKeyPage(result: ListAgentKeysResult): Page<AgentKeyResponse> {
  return {
    data: result.items.map(toAgentKeyResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}

// Security: the only reveal() in the module; the full key goes on the wire this once.
export function toCreatedAgentKeyResponse(result: CreateAgentKeyResult): CreatedAgentKeyResponse {
  return { ...toAgentKeyResponse(result), secret: result.secret.reveal() };
}
