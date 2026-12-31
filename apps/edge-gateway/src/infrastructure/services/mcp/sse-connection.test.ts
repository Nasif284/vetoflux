import { ErrorCodes } from "@vetoflux/errors";
import {
  TransportFailures,
  UpstreamRequestError,
  type IGuardedOperation,
  type IGuardedRequest,
  type IGuardedResponse,
} from "@vetoflux/mcp-transport";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IMcpSession } from "../../../application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  IUpstreamCall,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { ProtocolVersions } from "../../../domain/enums/protocol-version.enum.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { SseConnection } from "./sse-connection.ts";

const HANDSHAKE_MS = 50;
const SESSION: IMcpSession = {
  upstreamSessionId: null,
  protocolVersion: ProtocolVersions.V2025_06_18,
  idKey: new Uint8Array(32).fill(1),
};
const CALL: IUpstreamCall = {
  requestId: "agent-1",
  name: "echo",
  arguments: null,
  progressToken: null,
};
const LISTENER: ICallListener = { streamStarted: () => undefined, progressed: () => undefined };
const ENDPOINT = "event: endpoint\ndata: /messages?session=1\n\n";

interface ISentMessage {
  readonly id?: string;
  readonly method?: string;
}

/** An SSE upstream in memory; `onMessage` decides how a POST is accepted. */
class ScriptedSseUpstream {
  opening = ENDPOINT;
  contentType = "text/event-stream; charset=utf-8";
  onMessage: (message: ISentMessage) => Promise<number> = (message) => {
    this.answer(message);
    return Promise.resolve(202);
  };
  readonly requests: IGuardedRequest[] = [];
  opened = 0;
  closed = 0;
  readonly #stream = new TransformStream<Uint8Array, Uint8Array>();
  readonly #writer = this.#stream.writable.getWriter();

  open(): IGuardedOperation {
    this.opened += 1;
    return {
      request: (request) => this.#receive(request),
      close: () => {
        this.closed += 1;
        const stopped = new UpstreamRequestError(TransportFailures.UNREACHABLE);
        this.#writer.abort(stopped).catch(() => undefined);
      },
    };
  }

  answer({ id, method }: ISentMessage): void {
    if (id === undefined) return;
    const result = method === "initialize" ? { protocolVersion: "2024-11-05" } : { ok: true };
    this.#write(`data: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`);
  }

  /** Sends a request of the upstream's own. */
  ask(): void {
    this.#write('data: {"jsonrpc":"2.0","id":"srv-1","method":"ping"}\n\n');
  }

  async #receive(request: IGuardedRequest): Promise<IGuardedResponse> {
    this.requests.push(request);
    if (request.method === "GET") {
      this.#write(this.opening);
      return {
        status: 200,
        headers: { "content-type": this.contentType },
        body: this.#stream.readable,
      };
    }
    const status = await this.onMessage(JSON.parse(request.body ?? "") as ISentMessage);
    return { status, headers: {}, body: new ReadableStream<Uint8Array>() };
  }

  #write(text: string): void {
    this.#writer.write(Buffer.from(text)).catch(() => undefined);
  }
}

let upstream: ScriptedSseUpstream;
let connection: SseConnection;

beforeEach(() => {
  upstream = new ScriptedSseUpstream();
  connection = new SseConnection({
    shortRequests: upstream,
    calls: upstream,
    url: new URL("https://mcp.example.test/sse?team=1"),
    credential: UpstreamCredential.bearer("made-up-token-0001"),
    signal: new AbortController().signal,
    takeAnswerBytes: () => true,
    maxMessageBytes: 5_000,
    maxServerRequests: 2,
    handshakeMs: HANDSHAKE_MS,
  });
});

afterEach(() => {
  connection.close();
  vi.useRealTimers();
});

describe("SseConnection", () => {
  it.each([
    ["a message instead of the endpoint", 'data: {"jsonrpc":"2.0","method":"hello"}\n\n'],
    ["an endpoint over plain http", "event: endpoint\ndata: http://mcp.example.test/m\n\n"],
    ["an endpoint on another port", "event: endpoint\ndata: https://mcp.example.test:8443/m\n\n"],
    ["an endpoint that is no URL", "event: endpoint\ndata: https://[\n\n"],
  ])("refuses a stream that opens with %s, and posts nothing", async (_name, opening) => {
    upstream.opening = opening;

    await expect(connection.prepareCall()).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
    expect(upstream.requests).toHaveLength(1);
  });

  it("refuses an answer to the GET that is no event stream", async () => {
    upstream.contentType = "text/html";

    await expect(connection.prepareCall()).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_INVALID_RESPONSE,
    });
    expect(upstream.requests).toHaveLength(1);
  });

  it("returns an answer that arrives although the POST is never accepted", async () => {
    await connection.prepareCall();
    upstream.onMessage = (message) => {
      upstream.answer(message);
      return new Promise(() => undefined);
    };

    expect(await connection.callTool(SESSION, CALL, LISTENER)).toEqual({
      kind: "result",
      result: { ok: true },
    });
  });

  it("does not wait on the stream when the POST of a call is refused", async () => {
    await connection.prepareCall();
    upstream.onMessage = () => Promise.resolve(500);

    await expect(connection.callTool(SESSION, CALL, LISTENER)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
      retryable: false,
    });
  });

  it.each([
    ["is refused", () => Promise.resolve(400)],
    [
      "cannot connect",
      () => Promise.reject(new UpstreamRequestError(TransportFailures.TLS_FAILED)),
    ],
    ["is never accepted", () => new Promise<number>(() => undefined)],
  ])(
    "returns the answer of a call when our refusal of a server request %s",
    async (_n, refusal) => {
      await connection.prepareCall();
      upstream.onMessage = (message) => {
        if (message.method === undefined) {
          return refusal();
        }
        upstream.ask();
        upstream.answer(message);
        return Promise.resolve(202);
      };

      expect(await connection.callTool(SESSION, CALL, LISTENER)).toMatchObject({ kind: "result" });
    },
  );

  it("stops the handshake timer once the handshake is done", async () => {
    vi.useFakeTimers();
    await connection.prepareCall();

    await vi.advanceTimersByTimeAsync(HANDSHAKE_MS * 2);

    expect(upstream.closed).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("contacts nothing for a cancellation", async () => {
    await connection.cancel();

    expect(upstream.opened).toBe(0);
  });

  it("opens nothing after it is closed", async () => {
    connection.close();

    await expect(connection.callTool(SESSION, CALL, LISTENER)).rejects.toMatchObject({
      code: ErrorCodes.UPSTREAM_UNREACHABLE,
    });
    expect(upstream.opened).toBe(0);
  });
});
