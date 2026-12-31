import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";

/** What `initialize` agreed on with the upstream. */
export interface IUpstreamSession {
  /** Null when the upstream gave no session id. */
  readonly upstreamSessionId: string | null;
  readonly protocolVersion: ProtocolVersion;
}

/** A session an agent has opened. */
export interface IMcpSession extends IUpstreamSession {
  /** 32 random bytes of this session, for the request ids its upstream sees. */
  readonly idKey: Uint8Array;
}

/** Whom a session belongs to; a token opens for exactly the same four values. */
export interface ISessionOwner {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly upstreamId: string;
  readonly baseUrl: string;
}

export interface ISessionToken {
  /** Gives the session its id key; the token is good for 24 hours. */
  seal(session: IUpstreamSession, owner: ISessionOwner): string;
  /** Null for a token that is malformed, changed, expired or another owner's. */
  open(token: string, owner: ISessionOwner): IMcpSession | null;
}
