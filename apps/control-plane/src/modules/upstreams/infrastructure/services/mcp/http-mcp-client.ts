import { ErrorRules } from "@vetoflux/errors";
import {
  TransportFailures,
  UpstreamRequestError,
  type IGuardedOperation,
  type TransportFailure,
} from "@vetoflux/mcp-transport";
import type {
  ListToolsResult,
  IMcpTarget,
  IUpstreamMcpClient,
} from "../../../application/ports/services/upstream-mcp-client.port.ts";
import {
  UpstreamSyncFailures,
  type UpstreamSyncFailure,
} from "../../../domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { GuardedHttpsTransport } from "../http/guarded-https-transport.ts";
import { invalidResponse } from "./json-rpc-messages.ts";
import type { IMcpSession } from "./mcp-session.ts";
import { SseSession } from "./sse-session.ts";
import { StreamableHttpSession } from "./streamable-http-session.ts";

const SYNC_FAILURES: Readonly<Record<TransportFailure, UpstreamSyncFailure>> = {
  [TransportFailures.UNREACHABLE]: UpstreamSyncFailures.UNREACHABLE,
  [TransportFailures.BLOCKED_ADDRESS]: UpstreamSyncFailures.BLOCKED_ADDRESS,
  [TransportFailures.TLS_FAILED]: UpstreamSyncFailures.TLS_FAILED,
  [TransportFailures.TIMEOUT]: UpstreamSyncFailures.TIMEOUT,
  [TransportFailures.HTTP_STATUS]: UpstreamSyncFailures.HTTP_STATUS,
  [TransportFailures.CREDENTIAL_REJECTED]: UpstreamSyncFailures.CREDENTIAL_REJECTED,
  [TransportFailures.REDIRECT_REFUSED]: UpstreamSyncFailures.REDIRECT_REFUSED,
  [TransportFailures.TOO_LARGE]: UpstreamSyncFailures.TOO_LARGE,
  [TransportFailures.INVALID_RESPONSE]: UpstreamSyncFailures.INVALID_RESPONSE,
  [TransportFailures.ABORTED]: UpstreamSyncFailures.UNREACHABLE,
};

const CLIENT_INFO = { name: "vetoflux-sync", version: "1" };

export interface IMcpClientLimits {
  /** Data of one server-sent event. */
  maxEventBytes: number;
  maxPages: number;
  maxTools: number;
  maxCursorLength: number;
  /** Requests from the server that are answered with "method not found" before giving up. */
  maxServerRequests: number;
  /** How long to wait for the server to confirm the end of a session. */
  endSessionMs: number;
}

export interface IHttpMcpClientDeps {
  transport: GuardedHttpsTransport;
  limits: IMcpClientLimits;
}

/** Only `initialize` and `tools/list`; it never calls a tool. */
export class HttpMcpClient implements IUpstreamMcpClient {
  readonly #transport: GuardedHttpsTransport;
  readonly #limits: IMcpClientLimits;

  constructor(deps: IHttpMcpClientDeps) {
    this.#transport = deps.transport;
    this.#limits = deps.limits;
  }

  async listTools(
    target: IMcpTarget,
    credential: UpstreamCredential | null,
  ): Promise<ListToolsResult> {
    const startedAt = performance.now();
    const operation = this.#transport.open(target, credential);
    try {
      const session = await this.#openSession(operation, target);
      try {
        await initialize(session);
        const tools = await this.#readPages(session);
        return { outcome: "listed", tools, durationMs: Math.round(performance.now() - startedAt) };
      } finally {
        await this.#end(session);
      }
    } catch (error) {
      if (error instanceof UpstreamRequestError) {
        return { outcome: "failed", failure: SYNC_FAILURES[error.failure] };
      }
      throw error;
    } finally {
      operation.close();
    }
  }

  async #openSession(operation: IGuardedOperation, target: IMcpTarget): Promise<IMcpSession> {
    const url = new URL(target.baseUrl.value);
    switch (target.transport) {
      case UpstreamTransports.STREAMABLE_HTTP:
        return new StreamableHttpSession(operation, url, this.#limits);
      case UpstreamTransports.SSE:
        return SseSession.open(operation, url, this.#limits);
      case UpstreamTransports.STDIO:
        throw UpstreamsErrors.settingsInvalid("transport", ErrorRules.ONE_OF);
    }
  }

  async #readPages(session: IMcpSession): Promise<unknown[]> {
    const { maxPages, maxTools, maxCursorLength } = this.#limits;
    const tools: unknown[] = [];
    const seenCursors = new Set<string>();
    let params: { cursor?: string } = {};
    for (let page = 1; page <= maxPages; page += 1) {
      const { tools: listed, nextCursor } = await session.request("tools/list", params);
      if (!Array.isArray(listed)) {
        throw invalidResponse();
      }
      if (tools.length + listed.length > maxTools) {
        throw new UpstreamRequestError(TransportFailures.TOO_LARGE);
      }
      tools.push(...(listed as unknown[]));
      // Some servers send null instead of leaving the last cursor out.
      if (nextCursor === undefined || nextCursor === null) {
        return tools;
      }
      if (
        typeof nextCursor !== "string" ||
        nextCursor.length > maxCursorLength ||
        seenCursors.has(nextCursor)
      ) {
        throw invalidResponse();
      }
      seenCursors.add(nextCursor);
      params = { cursor: nextCursor };
    }
    // Security: a cut list would archive the tools it leaves out, so too many pages is a failure.
    throw new UpstreamRequestError(TransportFailures.TOO_LARGE);
  }

  // The tools are already known, so a server that cannot end the session changes nothing.
  async #end(session: IMcpSession): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeLimit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.#limits.endSessionMs);
    });
    await Promise.race([session.end().catch(() => undefined), timeLimit]);
    clearTimeout(timer);
  }
}

async function initialize(session: IMcpSession): Promise<void> {
  const { protocolVersion } = await session.request("initialize", {
    protocolVersion: session.protocolVersions[0],
    capabilities: {},
    clientInfo: CLIENT_INFO,
  });
  const agreed = session.protocolVersions.find((version) => version === protocolVersion);
  if (agreed === undefined) {
    throw invalidResponse();
  }
  session.useProtocolVersion(agreed);
  await session.notify("notifications/initialized");
}
