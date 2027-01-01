import { randomUUID } from "node:crypto";
import { Metadata, status, type ServiceError } from "@grpc/grpc-js";
import {
  AgentEnvironment,
  EvaluationMode,
  type EvaluateRequest,
  type EvaluateResponse,
  type PolicyEngineClient,
  type Verdict,
} from "@vetoflux/proto/policy";

export const TOOL_NAME = "run_query";

const EVALUATE_TIMEOUT_MS = 5_000;
const BUILD_TIMEOUT_MS = 10_000;

export interface IVerdictQuestion {
  /** UUIDs, without the public prefix. */
  workspaceId: string;
  policyVersionId: string;
  bundle: Buffer;
  bundleHash: Buffer;
  /** Arguments of a call to the tool `TOOL_NAME`. */
  args: object;
}

/** S2 builds a policy on first use, which can take longer than it gives one verdict. */
export async function verdictOf(
  client: PolicyEngineClient,
  question: IVerdictQuestion,
): Promise<Verdict> {
  const deadline = Date.now() + BUILD_TIMEOUT_MS;
  for (;;) {
    try {
      return await evaluate(client, question);
    } catch (error) {
      if ((error as ServiceError).code !== status.DEADLINE_EXCEEDED || Date.now() > deadline) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

function evaluate(client: PolicyEngineClient, question: IVerdictQuestion): Promise<Verdict> {
  const { workspaceId, policyVersionId, bundle, bundleHash, args } = question;
  const request: EvaluateRequest = {
    requestId: randomUUID(),
    workspaceId,
    mode: EvaluationMode.EVALUATION_MODE_LIVE,
    policy: { policyVersionId, bundleHash, bundle },
    agent: {
      id: randomUUID(),
      name: "agent",
      environment: AgentEnvironment.AGENT_ENVIRONMENT_DEVELOPMENT,
    },
    session: { id: "", readPrivate: false, readUntrusted: false },
    toolCall: {
      toolId: randomUUID(),
      toolName: TOOL_NAME,
      upstreamId: randomUUID(),
      upstreamName: "database",
      labels: {
        readsPrivate: false,
        readsUntrusted: false,
        sendsExternal: false,
        writesData: false,
        canReceivePii: false,
      },
      argumentsJson: Buffer.from(JSON.stringify(args)),
    },
  };
  const metadata = new Metadata();
  metadata.set("x-vf-request-id", request.requestId);
  metadata.set("x-vf-workspace-id", request.workspaceId);
  return new Promise((resolve, reject) => {
    client.evaluate(
      request,
      metadata,
      { deadline: new Date(Date.now() + EVALUATE_TIMEOUT_MS) },
      (error: ServiceError | null, response: EvaluateResponse) => {
        if (error === null) {
          resolve(response.verdict);
        } else {
          reject(error);
        }
      },
    );
  });
}
