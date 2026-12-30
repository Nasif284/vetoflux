import type {
  IMcpSession,
  ISessionOwner,
  ISessionToken,
  IUpstreamSession,
} from "../../../src/application/ports/services/session-token.port.ts";

/** The id key of every session this fake opens. */
export const FAKE_ID_KEY = new Uint8Array(32).fill(3);

export class FakeSessionToken implements ISessionToken {
  refusesAll = false;
  readonly #sealed = new Map<string, { session: IUpstreamSession; owner: ISessionOwner }>();

  seal(session: IUpstreamSession, owner: ISessionOwner): string {
    const token = `session-token-${String(this.#sealed.size + 1)}`;
    this.#sealed.set(token, { session: { ...session }, owner: { ...owner } });
    return token;
  }

  open(token: string, owner: ISessionOwner): IMcpSession | null {
    const entry = this.#sealed.get(token);
    if (this.refusesAll || entry === undefined || !isSameOwner(entry.owner, owner)) {
      return null;
    }
    return { ...entry.session, idKey: FAKE_ID_KEY };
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
