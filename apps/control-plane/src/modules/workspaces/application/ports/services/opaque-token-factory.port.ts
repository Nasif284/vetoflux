import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface IOpaqueToken {
  value: string;
  hash: TokenHash;
}

export interface IOpaqueTokenFactory {
  create(): IOpaqueToken;

  hashOf(value: string): TokenHash;
}
