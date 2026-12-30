import {
  GuardedHttpsTransport,
  type AddressPolicy,
  type ResolveHost,
} from "@vetoflux/mcp-transport";
import type {
  IUpstreamConnection,
  IUpstreamMcp,
  IUpstreamTarget,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { SseConnection } from "./sse-connection.ts";
import { StreamableHttpConnection } from "./streamable-http-connection.ts";

const USER_AGENT = "vetoflux-gateway/1";

export interface IUpstreamMcpLimits {
  /** DNS, TCP and TLS together, for each request. */
  readonly connectMs: number;
  /** All of `initialize`, one agent request's `tools/list` pages, or a cancellation. */
  readonly shortRequestMs: number;
  /** The longest time a tool call may go without a byte from the upstream. */
  readonly callSilenceMs: number;
  readonly callMs: number;
  readonly maxMessageBytes: number;
  readonly maxResponseBytes: number;
  /** Requests from the upstream that are answered "method not found" before giving up. */
  readonly maxServerRequests: number;
}

export interface IHttpUpstreamMcpDeps {
  readonly resolveHost: ResolveHost;
  readonly isAllowedAddress: AddressPolicy;
  readonly limits: IUpstreamMcpLimits;
}

export class HttpUpstreamMcp implements IUpstreamMcp {
  readonly #limits: IUpstreamMcpLimits;
  readonly #shortRequests: GuardedHttpsTransport;
  readonly #calls: GuardedHttpsTransport;

  constructor({ resolveHost, isAllowedAddress, limits }: IHttpUpstreamMcpDeps) {
    const { connectMs, shortRequestMs, callMs, callSilenceMs, maxResponseBytes } = limits;
    const shared = { resolveHost, isAllowedAddress, userAgent: USER_AGENT };
    this.#limits = limits;
    this.#shortRequests = new GuardedHttpsTransport({
      ...shared,
      limits: { connectMs, operationMs: shortRequestMs, maxResponseBytes },
    });
    this.#calls = new GuardedHttpsTransport({
      ...shared,
      limits: { connectMs, operationMs: callMs, silenceMs: callSilenceMs, maxResponseBytes },
    });
  }

  connect({ upstream, credential, signal, takeAnswerBytes }: IUpstreamTarget): IUpstreamConnection {
    const { baseUrl, transport } = upstream;
    if (baseUrl === null) {
      return unsupportedConnection();
    }
    const deps = {
      shortRequests: this.#shortRequests,
      calls: this.#calls,
      url: new URL(baseUrl),
      credential,
      signal,
      takeAnswerBytes,
      maxMessageBytes: this.#limits.maxMessageBytes,
      maxServerRequests: this.#limits.maxServerRequests,
    };
    switch (transport) {
      case UpstreamTransports.STREAMABLE_HTTP:
        return new StreamableHttpConnection(deps);
      case UpstreamTransports.SSE:
        return new SseConnection({ ...deps, handshakeMs: this.#limits.shortRequestMs });
      default:
        return unsupportedConnection();
    }
  }
}

function unsupportedConnection(): IUpstreamConnection {
  const refuse = (): Promise<never> =>
    Promise.reject(
      EdgeGatewayErrors.upstreamUnreachable(new Error("The transport is not supported yet")),
    );
  return {
    initialize: refuse,
    listTools: refuse,
    prepareCall: refuse,
    callTool: refuse,
    cancel: refuse,
    close: () => undefined,
  };
}
