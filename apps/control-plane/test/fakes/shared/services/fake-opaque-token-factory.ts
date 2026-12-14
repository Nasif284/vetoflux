import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";

// Shared by several modules, so it names no module's port; TypeScript matches it by shape.
interface OpaqueToken {
  value: string;
  hash: TokenHash;
}

// Token n is "opaque-token-n" with a hash of 32 bytes of n; unknown values hash to zeros.
export class FakeOpaqueTokenFactory {
  readonly issued: OpaqueToken[] = [];

  create(): OpaqueToken {
    const n = this.issued.length + 1;
    const token = {
      value: `opaque-token-${String(n)}`,
      hash: TokenHash.create(new Uint8Array(32).fill(n)),
    };
    this.issued.push(token);
    return token;
  }

  hashOf(value: string): TokenHash {
    const issued = this.issued.find((token) => token.value === value);
    return issued === undefined ? TokenHash.create(new Uint8Array(32)) : issued.hash;
  }
}
