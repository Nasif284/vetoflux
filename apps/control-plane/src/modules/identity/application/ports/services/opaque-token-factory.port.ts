import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface OpaqueToken {
  /** The secret given to the client once. Never stored or logged. */
  value: string;
  /** SHA-256 of `value`: the only form that is stored. */
  hash: TokenHash;
}

export interface OpaqueTokenFactory {
  /** A new 256-bit random token, base64url encoded, with its hash. */
  create(): OpaqueToken;

  /** SHA-256 of a token the client sent back, to look it up by its stored hash. */
  hashOf(value: string): TokenHash;
}
