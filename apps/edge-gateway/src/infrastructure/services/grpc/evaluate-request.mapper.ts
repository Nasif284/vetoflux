import {
  AgentEnvironment as AgentEnvironmentMessage,
  EvaluationMode,
  type EvaluateRequest,
} from "@vetoflux/proto/policy";
import type { IVerdictRequest } from "../../../application/ports/services/verdict-client.port.ts";
import {
  AgentEnvironments,
  type AgentEnvironment,
} from "../../../domain/enums/agent-environment.enum.ts";

const NO_BYTES = new Uint8Array();

const ENVIRONMENTS: Readonly<Record<AgentEnvironment, AgentEnvironmentMessage>> = {
  [AgentEnvironments.PRODUCTION]: AgentEnvironmentMessage.AGENT_ENVIRONMENT_PRODUCTION,
  [AgentEnvironments.STAGING]: AgentEnvironmentMessage.AGENT_ENVIRONMENT_STAGING,
  [AgentEnvironments.DEVELOPMENT]: AgentEnvironmentMessage.AGENT_ENVIRONMENT_DEVELOPMENT,
};

/** Without `policyBytes` it only names the policy, which the engine usually still has. */
export function toEvaluateRequest(
  request: IVerdictRequest,
  policyBytes: Uint8Array = NO_BYTES,
): EvaluateRequest {
  const { readPrivate, readUntrusted } = request.sessionFlags;
  return {
    requestId: request.requestId,
    workspaceId: request.workspaceId,
    mode: EvaluationMode.EVALUATION_MODE_LIVE,
    policy: {
      policyVersionId: request.policyVersionId,
      bundleHash: Buffer.from(request.policyBundle.hash),
      bundle: Buffer.from(policyBytes),
    },
    agent: {
      id: request.agentId,
      name: request.agentName,
      environment: ENVIRONMENTS[request.agentEnvironment],
    },
    session: {
      id: request.sessionLabel ?? "",
      // Security: an unknown flag stays unset, which the engine reads as true.
      readPrivate: readPrivate ?? undefined,
      readUntrusted: readUntrusted ?? undefined,
    },
    toolCall: {
      toolId: request.toolId,
      toolName: request.toolName,
      upstreamId: request.upstreamId,
      upstreamName: request.upstreamName,
      labels: request.toolLabels,
      // Security: written like the call itself, so the engine judges exactly what is forwarded.
      argumentsJson: Buffer.from(JSON.stringify(request.arguments ?? {})),
    },
  };
}
