import {
  Metadata,
  status,
  type ChannelCredentials,
  type ChannelOptions,
  type ServiceError,
} from "@grpc/grpc-js";
import {
  PolicyEngineClient,
  Verdict as VerdictMessage,
  type EvaluateRequest,
  type EvaluateResponse,
} from "@vetoflux/proto/policy";
import type {
  IVerdictClient,
  IVerdictRequest,
} from "../../../application/ports/services/verdict-client.port.ts";
import { Verdicts, type Verdict } from "../../../domain/enums/verdict.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { toEvaluateRequest } from "./evaluate-request.mapper.ts";

const CHANNEL_OPTIONS: ChannelOptions = {
  // One connection always reaches the same worker of the policy engine, so none may be shared.
  "grpc.use_local_subchannel_pool": 1,
  // Security: a proxy named in the environment would see every tool argument.
  "grpc.enable_http_proxy": 0,
  // Only this client decides on a second try.
  "grpc.enable_retries": 0,
  // Every call is refused until the connection is back, so it is tried again quickly.
  "grpc.initial_reconnect_backoff_ms": 100,
  "grpc.max_reconnect_backoff_ms": 1_000,
};

export interface IGrpcVerdictClientOptions {
  /** Host and port of the policy engine. */
  readonly address: string;
  readonly credentials: ChannelCredentials;
  readonly connections: number;
  /** For the whole verdict, with the second try. */
  readonly timeoutMs: number;
}

/** Its name is the only part of an error that reaches the log. */
class PolicyEngineError extends Error {
  override readonly name: string;

  constructor(problem: string) {
    super("The policy engine gave no usable verdict");
    this.name = `PolicyEngineError(${problem})`;
  }
}

/** Asks the policy engine over gRPC. Every failure rejects, which blocks the call. */
export class GrpcVerdictClient implements IVerdictClient {
  readonly #connections: readonly PolicyEngineClient[];
  readonly #timeoutMs: number;
  #next = 0;

  constructor({ address, credentials, connections, timeoutMs }: IGrpcVerdictClientOptions) {
    this.#connections = Array.from(
      { length: connections },
      () => new PolicyEngineClient(address, credentials, CHANNEL_OPTIONS),
    );
    this.#timeoutMs = timeoutMs;
  }

  async evaluate(request: IVerdictRequest): Promise<Verdict> {
    const deadline = new Date(Date.now() + this.#timeoutMs);
    // The same connection for both tries, so the policy reaches the worker that asked for it.
    const connection = this.#nextConnection();
    const message = toEvaluateRequest(request);
    let answer = await send(connection, message, deadline);
    if (answer === status.NOT_FOUND) {
      const { policyBundle } = request;
      answer = await send(connection, toEvaluateRequest(request, policyBundle.bytes), deadline);
    }
    if (typeof answer === "number") {
      throw noVerdict(status[answer]);
    }
    return toVerdict(answer, message);
  }

  close(): void {
    for (const connection of this.#connections) {
      connection.close();
    }
  }

  #nextConnection(): PolicyEngineClient {
    const connection = this.#connections[this.#next];
    this.#next = (this.#next + 1) % this.#connections.length;
    if (connection === undefined) {
      throw noVerdict("NO_CONNECTION");
    }
    return connection;
  }
}

/** Resolves with the status code of a failure, so the server's text goes no further. */
function send(
  connection: PolicyEngineClient,
  message: EvaluateRequest,
  deadline: Date,
): Promise<EvaluateResponse | status> {
  const metadata = new Metadata();
  metadata.set("x-vf-request-id", message.requestId);
  metadata.set("x-vf-workspace-id", message.workspaceId);
  return new Promise((resolve) => {
    connection.evaluate(
      message,
      metadata,
      { deadline },
      (error: ServiceError | null, response: EvaluateResponse) => {
        resolve(error === null ? response : error.code);
      },
    );
  });
}

function toVerdict(response: EvaluateResponse, { requestId, policy }: EvaluateRequest): Verdict {
  // Security: an answer to another question must not decide this one.
  if (
    response.requestId !== requestId ||
    response.policyVersionId !== policy?.policyVersionId ||
    Buffer.compare(response.policyBundleHash, policy.bundleHash) !== 0
  ) {
    throw noVerdict("FOREIGN_ANSWER");
  }
  // Security: nobody can approve a call yet, so REQUIRE_APPROVAL blocks it.
  switch (response.verdict) {
    case VerdictMessage.VERDICT_ALLOW:
      return Verdicts.ALLOW;
    case VerdictMessage.VERDICT_BLOCK:
    case VerdictMessage.VERDICT_REQUIRE_APPROVAL:
      return Verdicts.BLOCK;
    default:
      throw noVerdict("UNKNOWN_VERDICT");
  }
}

function noVerdict(problem = "UNKNOWN_STATUS"): Error {
  return EdgeGatewayErrors.gatewayUnavailable(new PolicyEngineError(problem));
}
