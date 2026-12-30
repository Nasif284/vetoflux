import type {
  IMcpSession,
  IUpstreamSession,
} from "../../../src/application/ports/services/session-token.port.ts";
import type {
  ICallListener,
  IToolsPage,
  IUpstreamCall,
  IUpstreamConnection,
  IUpstreamMcp,
  IUpstreamTarget,
  McpRequestId,
  UpstreamAnswer,
} from "../../../src/application/ports/services/upstream-mcp.port.ts";
import {
  ProtocolVersions,
  type ProtocolVersion,
} from "../../../src/domain/enums/protocol-version.enum.ts";
import type { EventLog } from "./event-log.ts";
import { aRawTool } from "./fake-tool-fingerprinter.ts";

export type UpstreamOperation = "initialize" | "listTools" | "prepareCall" | "callTool" | "cancel";

export class FakeUpstreamMcp implements IUpstreamMcp {
  readonly targets: IUpstreamTarget[] = [];
  closed = 0;
  readonly initialized: ProtocolVersion[] = [];
  readonly listed: { session: IMcpSession; cursor: string | null }[] = [];
  readonly called: { session: IMcpSession; call: IUpstreamCall; listener: ICallListener }[] = [];
  readonly cancelled: { session: IMcpSession; requestId: McpRequestId }[] = [];

  sessionToReturn: IUpstreamSession = {
    upstreamSessionId: "upstream-session-1",
    protocolVersion: ProtocolVersions.V2025_06_18,
  };
  /** Whether a call needs a handshake with the upstream first, as over SSE. */
  needsPreparation = false;
  answer: UpstreamAnswer = { kind: "result", result: { content: [] } };
  /** The page answered for a cursor. */
  pageFor: (cursor: string | null) => IToolsPage = () => ({
    tools: [aRawTool()],
    nextCursor: null,
  });
  readonly failures: Partial<Record<UpstreamOperation, Error>> = {};
  readonly #log: EventLog;

  constructor(log: EventLog) {
    this.#log = log;
  }

  /** Connections made and not closed. */
  get open(): number {
    return this.targets.length - this.closed;
  }

  connect(target: IUpstreamTarget): IUpstreamConnection {
    this.#log.add("upstream.connect");
    this.targets.push(target);
    let isClosed = false;
    return {
      initialize: (version) => {
        this.initialized.push(version);
        return this.#run("initialize", () => this.sessionToReturn);
      },
      listTools: (session, cursor) => {
        this.listed.push({ session, cursor });
        return this.#run("listTools", () => this.pageFor(cursor));
      },
      prepareCall: () =>
        this.needsPreparation ? this.#run("prepareCall", () => true) : Promise.resolve(false),
      callTool: (session, call, listener) => {
        this.called.push({ session, call, listener });
        return this.#run("callTool", () => this.answer);
      },
      cancel: (session, requestId) => {
        this.cancelled.push({ session, requestId });
        return this.#run("cancel", () => undefined);
      },
      close: () => {
        this.#log.add("upstream.close");
        if (!isClosed) {
          isClosed = true;
          this.closed += 1;
        }
      },
    };
  }

  #run<Result>(operation: UpstreamOperation, result: () => Result): Promise<Result> {
    this.#log.add(`upstream.${operation}`);
    const failure = this.failures[operation];
    return failure === undefined ? Promise.resolve(result()) : Promise.reject(failure);
  }
}
