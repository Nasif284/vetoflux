import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface OpaqueToken {
  value: string;
  hash: TokenHash;
}

export interface OpaqueTokenFactory {
  create(): OpaqueToken;

  hashOf(value: string): TokenHash;
}
