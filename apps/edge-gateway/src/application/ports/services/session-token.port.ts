import type { ProtocolVersion } from "../../../domain/enums/protocol-version.enum.ts";

export interface IMcpSession {
  /** Null when the upstream gave no session id. */
  readonly upstreamSessionId: string | null;
  readonly protocolVersion: ProtocolVersion;
}

/** Whom a session belongs to; a token opens for exactly the same four values. */
export interface ISessionOwner {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly upstreamId: string;
  readonly baseUrl: string;
}

export interface ISessionToken {
  /** Good for 24 hours. */
  seal(session: IMcpSession, owner: ISessionOwner): string;
  /** Null for a token that is malformed, changed, expired or another owner's. */
  open(token: string, owner: ISessionOwner): IMcpSession | null;
}
