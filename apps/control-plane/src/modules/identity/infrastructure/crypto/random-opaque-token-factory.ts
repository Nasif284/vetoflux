import { randomToken, sha256 } from "@vetoflux/crypto";
import type {
  OpaqueToken,
  OpaqueTokenFactory,
} from "../../application/ports/services/opaque-token-factory.port.ts";
import { TokenHash } from "../../domain/value-objects/token-hash.value-object.ts";

const TOKEN_BYTES = 32;

/** 256-bit random tokens (refresh, email verification, OAuth state and nonce); only SHA-256 is stored. */
export class RandomOpaqueTokenFactory implements OpaqueTokenFactory {
  create(): OpaqueToken {
    const value = randomToken(TOKEN_BYTES);
    return { value, hash: this.hashOf(value) };
  }

  hashOf(value: string): TokenHash {
    return TokenHash.create(sha256(value));
  }
}
