import type { GrantSummary } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import { toPublicUpstreamId } from "../ids/upstream-id.ts";
import type { GrantResponse } from "../schemas/grant.response.ts";

export function toGrantResponse(summary: GrantSummary): GrantResponse {
  return {
    upstreamId: toPublicUpstreamId(summary.upstreamId),
    upstreamName: summary.upstreamName,
    toolScope: summary.toolScope,
    allowedToolNames: [...summary.allowedToolNames],
    allowedModels: [...summary.allowedModels],
    maxOutputTokens: summary.maxOutputTokens,
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
  };
}
