import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { IUpstreamSummary } from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import type { IGetUpstreamResult } from "../../../application/ports/use-cases/get-upstream.use-case.port.ts";
import type { IListUpstreamsResult } from "../../../application/ports/use-cases/list-upstreams.use-case.port.ts";
import { toPublicAgentId } from "../ids/agent-id.ts";
import { toPublicUpstreamId } from "../ids/upstream-id.ts";
import type { IUpstreamDetailResponse } from "../schemas/upstream-detail.response.ts";
import type { IUpstreamResponse } from "../schemas/upstream.response.ts";

export function toUpstreamResponse(summary: IUpstreamSummary): IUpstreamResponse {
  return {
    id: toPublicUpstreamId(summary.id),
    name: summary.name,
    kind: summary.kind,
    provider: summary.provider,
    baseUrl: summary.baseUrl,
    transport: summary.transport,
    authType: summary.authType,
    authHeaderName: summary.authHeaderName,
    status: summary.status,
    lastSyncedAt: summary.lastSyncedAt?.toISOString() ?? null,
    credentialVersion: summary.credentialVersion,
    credentialHint: summary.credentialHint,
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
    version: summary.version,
  };
}

export function toUpstreamPage(result: IListUpstreamsResult): IPage<IUpstreamResponse> {
  return {
    data: result.items.map(toUpstreamResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}

export function toUpstreamDetailResponse(result: IGetUpstreamResult): IUpstreamDetailResponse {
  return {
    ...toUpstreamResponse(result),
    grantedAgents: result.grantedAgents.map((agent) => ({
      agentId: toPublicAgentId(agent.agentId),
      agentName: agent.agentName,
    })),
  };
}
