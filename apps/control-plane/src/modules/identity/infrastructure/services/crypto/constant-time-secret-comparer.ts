import { constantTimeEqual, sha256 } from "@vetoflux/crypto";
import type { ISecretComparer } from "../../../application/ports/services/secret-comparer.port.ts";

export class ConstantTimeSecretComparer implements ISecretComparer {
  equal(a: string, b: string): boolean {
    // Security: compare SHA-256 digests, so neither the differing position nor length leaks.
    return constantTimeEqual(sha256(a), sha256(b));
  }
}
