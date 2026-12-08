import { constantTimeEqual, sha256 } from "@vetoflux/crypto";
import type { SecretComparer } from "../../application/ports/services/secret-comparer.port.ts";

export class ConstantTimeSecretComparer implements SecretComparer {
  equal(a: string, b: string): boolean {
    // Security: comparing the SHA-256 digests, not the strings, gives two 32-byte inputs every
    // time, so the comparison reveals neither where the values differ nor their lengths.
    return constantTimeEqual(sha256(a), sha256(b));
  }
}
