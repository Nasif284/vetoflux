import type { AgentGrant } from "../../domain/entities/agent-grant.entity.ts";
import type { IGrantSummary } from "../ports/use-cases/get-agent.use-case.port.ts";

export function toGrantSummary(grant: AgentGrant, upstreamName: string): IGrantSummary {
  return {
    upstreamId: grant.upstreamId.value,
    upstreamName,
    toolScope: grant.toolScope,
    allowedToolNames: [...grant.allowedToolNames.values],
    allowedModels: [...grant.allowedModels],
    maxOutputTokens: grant.maxOutputTokens,
    createdAt: grant.createdAt,
    updatedAt: grant.updatedAt,
  };
}
