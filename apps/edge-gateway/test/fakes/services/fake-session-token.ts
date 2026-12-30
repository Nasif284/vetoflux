import type {
  IMcpSession,
  ISessionOwner,
  ISessionToken,
} from "../../../src/application/ports/services/session-token.port.ts";

export class FakeSessionToken implements ISessionToken {
  refusesAll = false;
  readonly #sealed = new Map<string, { session: IMcpSession; owner: ISessionOwner }>();

  seal(session: IMcpSession, owner: ISessionOwner): string {
    const token = `session-token-${String(this.#sealed.size + 1)}`;
    this.#sealed.set(token, { session: { ...session }, owner: { ...owner } });
    return token;
  }

  open(token: string, owner: ISessionOwner): IMcpSession | null {
    const entry = this.#sealed.get(token);
    if (this.refusesAll || entry === undefined || !isSameOwner(entry.owner, owner)) {
      return null;
    }
    return entry.session;
  }
}

function isSameOwner(a: ISessionOwner, b: ISessionOwner): boolean {
  return (
    a.workspaceId === b.workspaceId &&
    a.agentId === b.agentId &&
    a.upstreamId === b.upstreamId &&
    a.baseUrl === b.baseUrl
  );
}
