import { open, seal } from "@vetoflux/crypto";
import type {
  OAuthState,
  OAuthStateSealer,
} from "../../application/ports/services/oauth-state-sealer.port.ts";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
// Browsers keep cookies up to about 4 KB; anything longer was not made here.
const MAX_SEALED_LENGTH = 4096;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
// Security: binds each sealed value to this purpose, so a value sealed for another use (such as
// an email payload) never opens as an OAuth state, even under the same key.
const ASSOCIATED_DATA = new TextEncoder().encode("oauth_state");

/**
 * Seals the Google sign-in state for its cookie (spec §12 Q9): AES-256-GCM, so the browser can
 * neither read the PKCE verifier and nonce nor change any field.
 * Format: base64url(12-byte nonce || ciphertext with its 16-byte tag); the plaintext is JSON
 * with `expiresAt` as epoch milliseconds.
 */
export class AesGcmOAuthStateSealer implements OAuthStateSealer {
  readonly #key: Uint8Array;

  constructor(key: Uint8Array) {
    if (key.length !== KEY_BYTES) {
      throw new Error(`OAuth state key must be ${String(KEY_BYTES)} bytes.`);
    }
    this.#key = key.slice();
  }

  seal(state: OAuthState): string {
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

  open(sealed: string): OAuthState | null {
    // Security: the cookie comes from the browser. Check its size and alphabet before decoding
    // (Node's base64url decoder skips characters it does not know instead of failing).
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

// Only this class can make an authenticated value, so a bad shape means a bug or an old format;
// either way the state is refused rather than trusted.
function parseState(json: string): OAuthState | null {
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
