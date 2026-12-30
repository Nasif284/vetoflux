import type { IMcpSession, ISessionOwner } from "./session-token.port.ts";

/** Turns an upstream's list cursor into one an agent may hold, and back. */
export interface IListCursor {
  seal(upstreamCursor: string, owner: ISessionOwner, session: IMcpSession): string;
  /** Null for a cursor that was changed, or made for another owner or session, or not made here. */
  open(cursor: string, owner: ISessionOwner, session: IMcpSession): string | null;
}
