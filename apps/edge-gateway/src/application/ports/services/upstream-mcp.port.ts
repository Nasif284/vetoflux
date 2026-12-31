import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { IMcpSession, IUpstreamSession } from "./session-token.port.ts";

export type McpRequestId = string | number;

export interface IToolsPage {
  /** Unchecked upstream data. */
  readonly tools: readonly unknown[];
  readonly nextCursor: string | null;
}

export interface IUpstreamCall {
  /** The agent's own id; the upstream sees another one, made from it. */
  readonly requestId: McpRequestId;
  readonly name: string;
  readonly arguments: Readonly<Record<string, unknown>> | null;
  /** The agent's own token; the upstream sees another one. */
  readonly progressToken: McpRequestId | null;
}

export type UpstreamAnswer =
  | { readonly kind: "result"; readonly result: Readonly<Record<string, unknown>> }
  | { readonly kind: "error"; readonly code: number; readonly message: string };

export interface ICallProgress {
  readonly progress: number;
  readonly total: number | null;
}

export interface ICallListener {
  /** The upstream answers as an event stream; called at most once, before any progress. */
  streamStarted(): void;
  progressed(progress: ICallProgress): void;
}

export interface IUpstreamTarget {
  readonly upstream: Upstream;
  readonly credential: UpstreamCredential | null;
  /** Aborting stops every open request. */
  readonly signal: AbortSignal;
  /** Counts bytes that arrive from the upstream; false when no more fit in memory. */
  readonly takeAnswerBytes: (bytes: number) => boolean;
}

/** Throws UPSTREAM_*, CREDENTIAL_REJECTED, or NOT_FOUND when the upstream forgot the session. */
export interface IUpstreamConnection {
  /** Asks for this version and finishes the handshake; the session holds the agent's version. */
  initialize(version: ProtocolVersion): Promise<IUpstreamSession>;
  listTools(session: IMcpSession, cursor: string | null): Promise<IToolsPage>;
  /** Does what must come before a call; true when it had to wait for the upstream. */
  prepareCall(): Promise<boolean>;
  /** Sends the call once and never again. */
  callTool(
    session: IMcpSession,
    call: IUpstreamCall,
    listener: ICallListener,
  ): Promise<UpstreamAnswer>;
  /** `requestId` is the agent's own id of the call; over SSE there is nothing to send. */
  cancel(session: IMcpSession, requestId: McpRequestId): Promise<void>;
  /** Stops what is open and drops the credential. */
  close(): void;
}

export interface IUpstreamMcp {
  connect(target: IUpstreamTarget): IUpstreamConnection;
}
