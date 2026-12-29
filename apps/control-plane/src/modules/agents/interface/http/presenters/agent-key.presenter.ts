import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  IAgentKeySummary,
  ICreateAgentKeyResult,
} from "../../../application/ports/use-cases/create-agent-key.use-case.port.ts";
import type { IListAgentKeysResult } from "../../../application/ports/use-cases/list-agent-keys.use-case.port.ts";
import { toPublicAgentId } from "../ids/agent-id.ts";
import { toPublicAgentKeyId } from "../ids/agent-key-id.ts";
import type { IAgentKeyResponse } from "../schemas/agent-key.response.ts";
import type { ICreatedAgentKeyResponse } from "../schemas/created-agent-key.response.ts";

export function toAgentKeyResponse(summary: IAgentKeySummary): IAgentKeyResponse {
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

export function toAgentKeyPage(result: IListAgentKeysResult): IPage<IAgentKeyResponse> {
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
export function toCreatedAgentKeyResponse(result: ICreateAgentKeyResult): ICreatedAgentKeyResponse {
  return { ...toAgentKeyResponse(result), secret: result.secret.reveal() };
}
