import {
  Metadata,
  status,
  type ChannelCredentials,
  type ChannelOptions,
  type ServiceError,
} from "@grpc/grpc-js";
import {
  PolicyEngineClient,
  type ValidatePolicyRequest,
  type ValidatePolicyResponse,
} from "@vetoflux/proto/policy";
import type {
  IPolicyToValidate,
  IPolicyValidator,
  IPolicyValidatorAnswer,
} from "../../../application/ports/services/policy-validator.port.ts";
import { PoliciesErrors } from "../../../domain/errors/policies.errors.ts";
import { toValidatePolicyRequest, toValidatorAnswer } from "./validate-policy.mapper.ts";

const CHANNEL_OPTIONS: ChannelOptions = {
  // Security: a proxy named in the environment would see every rule.
  "grpc.enable_http_proxy": 0,
  // A second try would cost the policy engine the same work again.
  "grpc.enable_retries": 0,
  // Security: settings in DNS could change how the policy engine is called.
  "grpc.service_config_disable_resolution": 1,
  // Room for a bundle of 256 KiB and a problem for each rule.
  "grpc.max_receive_message_length": 1024 * 1024,
  // Every validation is refused until the connection is back, so it is tried again quickly.
  "grpc.initial_reconnect_backoff_ms": 100,
  "grpc.max_reconnect_backoff_ms": 1_000,
};

export interface IGrpcPolicyValidatorOptions {
  /** Host and port of the policy engine. */
  readonly address: string;
  readonly credentials: ChannelCredentials;
  readonly timeoutMs: number;
}

/** Its code, the name of the gRPC status, is the only part of a failure that reaches the log. */
class PolicyEngineCallError extends Error {
  override readonly name = "PolicyEngineCallError";
  readonly code: string;

  constructor(code: string) {
    super("The policy engine gave no answer.");
    this.code = code;
  }
}

/** Asks the policy engine once. Every failure rejects, so the draft stays unvalidated. */
export class GrpcPolicyValidator implements IPolicyValidator {
  readonly #client: PolicyEngineClient;
  readonly #timeoutMs: number;

  constructor({ address, credentials, timeoutMs }: IGrpcPolicyValidatorOptions) {
    this.#client = new PolicyEngineClient(address, credentials, CHANNEL_OPTIONS);
    this.#timeoutMs = timeoutMs;
  }

  async validate(policy: IPolicyToValidate): Promise<IPolicyValidatorAnswer> {
    const answer = await this.#send(toValidatePolicyRequest(policy));
    if (typeof answer !== "number") {
      return toValidatorAnswer(answer);
    }
    const cause = new PolicyEngineCallError(status[answer]);
    throw answer === status.DEADLINE_EXCEEDED
      ? PoliciesErrors.validationTooSlow(cause)
      : PoliciesErrors.policyEngineUnavailable(cause);
  }

  close(): void {
    this.#client.close();
  }

  // Security: resolves with a failure's status code only, so the server's text goes no further.
  #send(message: ValidatePolicyRequest): Promise<ValidatePolicyResponse | status> {
    const metadata = new Metadata();
    metadata.set("x-vf-request-id", message.requestId);
    metadata.set("x-vf-workspace-id", message.workspaceId);
    const deadline = new Date(Date.now() + this.#timeoutMs);
    return new Promise((resolve) => {
      this.#client.validatePolicy(
        message,
        metadata,
        { deadline },
        (error: ServiceError | null, response: ValidatePolicyResponse) => {
          resolve(error === null ? response : error.code);
        },
      );
    });
  }
}
