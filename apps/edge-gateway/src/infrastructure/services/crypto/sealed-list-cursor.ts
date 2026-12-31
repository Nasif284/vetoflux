import type { IListCursor } from "../../../application/ports/services/list-cursor.port.ts";
import type {
  IMcpSession,
  ISessionOwner,
} from "../../../application/ports/services/session-token.port.ts";
import { hexHashOf, openText, ownerBinding, sealText } from "./sealed-text.ts";

// Room for an upstream cursor of 1,024 bytes.
const MAX_CURSOR_LENGTH = 2048;

/** Security: an agent's cursor would be free text to the upstream that no verdict sees. */
export class SealedListCursor implements IListCursor {
  readonly #key: Uint8Array;

  /** `key` must be 32 bytes. */
  constructor({ key }: { key: Uint8Array }) {
    this.#key = new Uint8Array(key);
  }

  seal(upstreamCursor: string, owner: ISessionOwner, session: IMcpSession): string {
    return sealText(this.#key, upstreamCursor, bindingOf(owner, session));
  }

  open(cursor: string, owner: ISessionOwner, session: IMcpSession): string | null {
    return cursor.length > MAX_CURSOR_LENGTH
      ? null
      : openText(this.#key, cursor, bindingOf(owner, session));
  }
}

function bindingOf(owner: ISessionOwner, { idKey }: IMcpSession): string {
  return `vetoflux:mcp-cursor:v1|${ownerBinding(owner)}|${hexHashOf(idKey)}`;
}
