import { randomToken, sha256 } from "@vetoflux/crypto";
import { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";

const TOKEN_BYTES = 32;

// No `implements OpaqueTokenFactory`: shared/ never imports a module, and each module declares
// its own port. TypeScript matches the shape, and each module's wiring checks it.
/** 256-bit random tokens (refresh, sign-up links, OAuth state and nonce); only SHA-256 is stored. */
export class RandomOpaqueTokenFactory {
  create(): { value: string; hash: TokenHash } {
    const value = randomToken(TOKEN_BYTES);
    return { value, hash: this.hashOf(value) };
  }

  hashOf(value: string): TokenHash {
    return TokenHash.create(sha256(value));
  }
}
