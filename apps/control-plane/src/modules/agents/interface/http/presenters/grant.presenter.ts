import type { IGrantSummary } from "../../../application/ports/use-cases/get-agent.use-case.port.ts";
import { toPublicUpstreamId } from "../ids/upstream-id.ts";
import type { IGrantResponse } from "../schemas/grant.response.ts";

export function toGrantResponse(summary: IGrantSummary): IGrantResponse {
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
