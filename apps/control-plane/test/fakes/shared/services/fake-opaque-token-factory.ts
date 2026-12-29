import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";

interface IOpaqueToken {
  value: string;
  hash: TokenHash;
}

export class FakeOpaqueTokenFactory {
  readonly issued: IOpaqueToken[] = [];

  create(): IOpaqueToken {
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
