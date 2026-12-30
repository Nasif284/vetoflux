import { randomToken } from "@vetoflux/crypto";
import type { IClock } from "../../../application/ports/services/clock.port.ts";
import type {
  IMcpSession,
  ISessionOwner,
  ISessionToken,
  IUpstreamSession,
} from "../../../application/ports/services/session-token.port.ts";
import { ProtocolNegotiation } from "../../../domain/services/protocol-negotiation.ts";
import { openText, ownerBinding, sealText } from "./sealed-text.ts";

const KEY_BYTES = 32;
const ID_KEY_BYTES = 32;
const LIFETIME_MS = 24 * 60 * 60 * 1000;
// Room for an upstream session id of 1,024 characters.
const MAX_TOKEN_LENGTH = 4096;

/** The gateway keeps no session state: the token holds it, sealed, and the agent carries it. */
export class SealedSessionToken implements ISessionToken {
  readonly #key: Uint8Array;
  readonly #clock: IClock;

  /** `key` must be 32 bytes. */
  constructor({ key, clock }: { key: Uint8Array; clock: IClock }) {
    // A bad key fails at startup, not on the first session.
    if (key.length !== KEY_BYTES) {
      throw new Error(`The session key must be ${String(KEY_BYTES)} bytes`);
    }
    this.#key = new Uint8Array(key);
    this.#clock = clock;
  }

  seal({ upstreamSessionId, protocolVersion }: IUpstreamSession, owner: ISessionOwner): string {
    const expiresAt = this.#clock.now().getTime() + LIFETIME_MS;
    const payload = JSON.stringify({
      sid: upstreamSessionId,
      ver: protocolVersion,
      exp: expiresAt,
      key: randomToken(ID_KEY_BYTES),
    });
    return sealText(this.#key, payload, bindingOf(owner));
  }

  open(token: string, owner: ISessionOwner): IMcpSession | null {
    if (token.length > MAX_TOKEN_LENGTH) {
      return null;
    }
    const payload = openText(this.#key, token, bindingOf(owner));
    return payload === null ? null : this.#read(payload);
  }

  #read(payload: string): IMcpSession | null {
    const { sid, ver, exp, key } = parsePayload(payload);
    const protocolVersion = typeof ver === "string" ? ProtocolNegotiation.supported(ver) : null;
    // Security: written as "still before", so an expiry that is not a number counts as expired.
    const isAlive = typeof exp === "number" && this.#clock.now().getTime() < exp;
    const idKey = typeof key === "string" ? new Uint8Array(Buffer.from(key, "base64url")) : null;
    if (!isAlive || protocolVersion === null || idKey?.length !== ID_KEY_BYTES) {
      return null;
    }
    if (sid !== null && typeof sid !== "string") {
      return null;
    }
    return { upstreamSessionId: sid, protocolVersion, idKey };
  }
}

// Security: the token opens only for the agent, upstream and address it was made for.
function bindingOf(owner: ISessionOwner): string {
  return `vetoflux:mcp-session:v1|${ownerBinding(owner)}`;
}

function parsePayload(payload: string): Record<string, unknown> {
  try {
    const body: unknown = JSON.parse(payload);
    return Object(body) as Record<string, unknown>;
  } catch {
    return {};
  }
}
