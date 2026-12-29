import { open, seal } from "@vetoflux/crypto";
import type {
  IOAuthState,
  IOAuthStateSealer,
} from "../../../application/ports/services/oauth-state-sealer.port.ts";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_SEALED_LENGTH = 4096;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ASSOCIATED_DATA = new TextEncoder().encode("oauth_state");

export class AesGcmOAuthStateSealer implements IOAuthStateSealer {
  readonly #key: Uint8Array;

  constructor(key: Uint8Array) {
    if (key.length !== KEY_BYTES) {
      throw new Error(`OAuth state key must be ${String(KEY_BYTES)} bytes.`);
    }
    this.#key = key.slice();
  }

  seal(state: IOAuthState): string {
    const plaintext = JSON.stringify({
      state: state.state,
      nonce: state.nonce,
      codeVerifier: state.codeVerifier,
      returnTo: state.returnTo,
      expiresAt: state.expiresAt.getTime(),
    });
    const sealed = seal(this.#key, new TextEncoder().encode(plaintext), ASSOCIATED_DATA);
    return Buffer.concat([sealed.nonce, sealed.ciphertext]).toString("base64url");
  }

  open(sealed: string): IOAuthState | null {
    // Security: check size and alphabet first; Node's base64url decoder skips unknown characters.
    if (sealed.length > MAX_SEALED_LENGTH || !BASE64URL.test(sealed)) {
      return null;
    }
    const bytes = new Uint8Array(Buffer.from(sealed, "base64url"));
    if (bytes.length < NONCE_BYTES + TAG_BYTES) {
      return null;
    }
    const plaintext = open(
      this.#key,
      { nonce: bytes.subarray(0, NONCE_BYTES), ciphertext: bytes.subarray(NONCE_BYTES) },
      ASSOCIATED_DATA,
    );
    if (plaintext === null) {
      return null;
    }
    return parseState(new TextDecoder().decode(plaintext));
  }
}

function parseState(json: string): IOAuthState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const { state, nonce, codeVerifier, returnTo, expiresAt } = parsed as Record<string, unknown>;
  if (
    typeof state !== "string" ||
    typeof nonce !== "string" ||
    typeof codeVerifier !== "string" ||
    typeof returnTo !== "string" ||
    typeof expiresAt !== "number" ||
    !Number.isFinite(expiresAt)
  ) {
    return null;
  }
  return { state, nonce, codeVerifier, returnTo, expiresAt: new Date(expiresAt) };
}
