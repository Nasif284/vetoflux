import {
  Server,
  ServerCredentials,
  type handleUnaryCall,
  type Metadata,
  type status,
} from "@grpc/grpc-js";
import {
  DecisionReason,
  PolicyEngineService,
  Verdict,
  type EvaluateRequest,
  type EvaluateResponse,
} from "@vetoflux/proto/policy";

export interface IReceivedEvaluate {
  readonly request: EvaluateRequest;
  readonly metadata: Metadata;
  /** Host and port of the caller's end of the connection. */
  readonly peer: string;
}

export type EngineReply = (
  | { readonly response: EvaluateResponse }
  | { readonly status: status; readonly details?: string; readonly metadata?: Metadata }
  | { readonly silent: true }
) & { readonly delayMs?: number };

/** An answer that echoes the question, as S2 does. */
export function answerTo(
  request: EvaluateRequest,
  verdict: Verdict = Verdict.VERDICT_ALLOW,
  overrides: Partial<EvaluateResponse> = {},
): EvaluateResponse {
  return {
    verdict,
    reason: DecisionReason.DECISION_REASON_NO_RULE_MATCHED,
    decidingRuleKey: "",
    matchedRules: [],
    approvalRoute: "",
    agentMessage: "",
    detections: [],
    requestId: request.requestId,
    policyVersionId: request.policy?.policyVersionId ?? "",
    policyBundleHash: request.policy?.bundleHash ?? Buffer.alloc(0),
    policyVersionNo: 1,
    ...overrides,
  };
}

/** A real gRPC server on loopback whose answers a test chooses. */
export class LoopbackPolicyEngine {
  readonly received: IReceivedEvaluate[] = [];
  /** Gets the question and its position, starting at 0. */
  script: (request: EvaluateRequest, index: number) => EngineReply = (request) => ({
    response: answerTo(request),
  });
  readonly #server = new Server();
  #port = 0;

  static async start(port = 0): Promise<LoopbackPolicyEngine> {
    const engine = new LoopbackPolicyEngine();
    await engine.#listen(port);
    return engine;
  }

  get port(): number {
    return this.#port;
  }

  get address(): string {
    return `127.0.0.1:${String(this.#port)}`;
  }

  stop(): void {
    this.#server.forceShutdown();
  }

  #listen(port: number): Promise<void> {
    const evaluate: handleUnaryCall<EvaluateRequest, EvaluateResponse> = (call, callback) => {
      const index = this.received.length;
      this.received.push({ request: call.request, metadata: call.metadata, peer: call.getPeer() });
      const reply = this.script(call.request, index);
      const send = (): void => {
        if ("response" in reply) {
          callback(null, reply.response);
        } else if ("status" in reply) {
          const { status: code, details = "refused", metadata } = reply;
          callback({ code, details, ...(metadata === undefined ? {} : { metadata }) });
        }
      };
      if (reply.delayMs === undefined) {
        send();
      } else {
        setTimeout(send, reply.delayMs);
      }
    };
    this.#server.addService(PolicyEngineService, { evaluate });
    return new Promise((resolve, reject) => {
      const address = `127.0.0.1:${String(port)}`;
      this.#server.bindAsync(address, ServerCredentials.createInsecure(), (error, bound) => {
        if (error === null) {
          this.#port = bound;
          resolve();
        } else {
          reject(error);
        }
      });
    });
  }
}
