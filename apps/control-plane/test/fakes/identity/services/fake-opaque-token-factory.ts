import { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import type {
  OpaqueToken,
  OpaqueTokenFactory,
} from "../../../../src/modules/identity/application/ports/services/opaque-token-factory.port.ts";

// Token n is "opaque-token-n"; its hash is 32 bytes of value n, so value and hash never match.
// A value it never issued hashes to 32 zero bytes, which no issued token has.
export class FakeOpaqueTokenFactory implements OpaqueTokenFactory {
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
