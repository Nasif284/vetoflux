import { randomToken, sha256 } from "@vetoflux/crypto";
import { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";

const TOKEN_BYTES = 32;

export class RandomOpaqueTokenFactory {
  create(): { value: string; hash: TokenHash } {
    const value = randomToken(TOKEN_BYTES);
    return { value, hash: this.hashOf(value) };
  }

  hashOf(value: string): TokenHash {
    return TokenHash.create(sha256(value));
  }
}
