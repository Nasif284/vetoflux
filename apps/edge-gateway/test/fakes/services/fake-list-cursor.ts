import type { IListCursor } from "../../../src/application/ports/services/list-cursor.port.ts";
import type {
  IMcpSession,
  ISessionOwner,
} from "../../../src/application/ports/services/session-token.port.ts";

export class FakeListCursor implements IListCursor {
  readonly #sealed = new Map<string, { cursor: string; boundTo: string }>();

  seal(upstreamCursor: string, owner: ISessionOwner, session: IMcpSession): string {
    const sealed = `sealed-cursor-${String(this.#sealed.size + 1)}`;
    this.#sealed.set(sealed, { cursor: upstreamCursor, boundTo: bindingOf(owner, session) });
    return sealed;
  }

  open(cursor: string, owner: ISessionOwner, session: IMcpSession): string | null {
    const entry = this.#sealed.get(cursor);
    return entry?.boundTo === bindingOf(owner, session) ? entry.cursor : null;
  }
}

function bindingOf(owner: ISessionOwner, { idKey }: IMcpSession): string {
  return JSON.stringify([
    owner.workspaceId,
    owner.agentId,
    owner.upstreamId,
    owner.baseUrl,
    ...idKey,
  ]);
}
