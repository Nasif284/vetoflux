import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { IAgentSummary } from "../../../application/ports/use-cases/create-agent.use-case.port.ts";
import type { IGetAgentResult } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import type { IListAgentsResult } from "../../../application/ports/use-cases/list-agents.use-case.port.ts";
import { toPublicAgentId } from "../ids/agent-id.ts";
import type { IAgentDetailResponse } from "../schemas/agent-detail.response.ts";
import type { IAgentResponse } from "../schemas/agent.response.ts";
import { toGrantResponse } from "./grant.presenter.ts";

export function toAgentResponse(summary: IAgentSummary): IAgentResponse {
  return {
    id: toPublicAgentId(summary.id),
    name: summary.name,
    description: summary.description,
    environment: summary.environment,
    status: summary.status,
    dailyBudgetMicros: summary.dailyBudgetMicros,
    sessionBudgetMicros: summary.sessionBudgetMicros,
    maxIdenticalCalls: summary.maxIdenticalCalls,
    loopWindowSeconds: summary.loopWindowSeconds,
    maxCallsPerMinute: summary.maxCallsPerMinute,
    maxCallsPerDay: summary.maxCallsPerDay,
    archivedAt: summary.archivedAt?.toISOString() ?? null,
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
    version: summary.version,
  };
}

export function toAgentPage(result: IListAgentsResult): IPage<IAgentResponse> {
  return {
    data: result.items.map(toAgentResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}

export function toAgentDetailResponse(result: IGetAgentResult): IAgentDetailResponse {
  return { ...toAgentResponse(result), grants: result.grants.map(toGrantResponse) };
}
