import {
  Server,
  ServerCredentials,
  type handleUnaryCall,
  type Metadata,
  type status,
} from "@grpc/grpc-js";
import { sha256 } from "@vetoflux/crypto";
import {
  PolicyBundle,
  PolicyEngineService,
  type ValidatePolicyRequest,
  type ValidatePolicyResponse,
} from "@vetoflux/proto/policy";

export interface IReceivedValidate {
  readonly request: ValidatePolicyRequest;
  readonly metadata: Metadata;
}

export type ValidateReply =
  | { readonly response: ValidatePolicyResponse }
  | { readonly status: status; readonly details?: string; readonly metadata?: Metadata }
  | { readonly silent: true };

/** The bundle S2 would compile from this request. */
export function bundleOf(
  request: ValidatePolicyRequest,
  overrides: Partial<PolicyBundle> = {},
): Buffer {
  const bundle: PolicyBundle = {
    formatVersion: 1,
    workspaceId: request.workspaceId,
    policyVersionId: request.policyVersionId,
    policyVersionNo: request.policyVersionNo,
    rules: request.rules,
    ...overrides,
  };
  return Buffer.from(PolicyBundle.encode(bundle).finish());
}

/** A valid answer for the request; the hash is that of the given bytes unless overridden. */
export function validAnswerTo(
  request: ValidatePolicyRequest,
  overrides: Partial<ValidatePolicyResponse> = {},
): ValidatePolicyResponse {
  const compiledBundle = overrides.compiledBundle ?? bundleOf(request);
  return {
    valid: true,
    errors: [],
    warnings: [],
    compiledBundle,
    bundleHash: Buffer.from(sha256(compiledBundle)),
    ...overrides,
  };
}

/** A real gRPC server on loopback whose answers a test chooses. */
export class LoopbackPolicyEngine {
  readonly received: IReceivedValidate[] = [];
  /** Gets the question and its position, starting at 0. */
  script: (
    request: ValidatePolicyRequest,
    index: number,
  ) => ValidateReply | Promise<ValidateReply> = (request) => ({
    response: validAnswerTo(request),
  });
  readonly #server = new Server();
  #port = 0;

  static async start(
    port = 0,
    credentials: ServerCredentials = ServerCredentials.createInsecure(),
  ): Promise<LoopbackPolicyEngine> {
    const engine = new LoopbackPolicyEngine();
    await engine.#listen(port, credentials);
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

  #listen(port: number, credentials: ServerCredentials): Promise<void> {
    const validatePolicy: handleUnaryCall<ValidatePolicyRequest, ValidatePolicyResponse> = (
      call,
      callback,
    ) => {
      const index = this.received.length;
      this.received.push({ request: call.request, metadata: call.metadata });
      void Promise.resolve(this.script(call.request, index)).then((reply) => {
        if ("response" in reply) {
          callback(null, reply.response);
        } else if ("status" in reply) {
          const { status: code, details = "refused", metadata } = reply;
          callback({ code, details, ...(metadata === undefined ? {} : { metadata }) });
        }
      });
    };
    this.#server.addService(PolicyEngineService, { validatePolicy });
    return new Promise((resolve, reject) => {
      const address = `127.0.0.1:${String(port)}`;
      this.#server.bindAsync(address, credentials, (error, bound) => {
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
