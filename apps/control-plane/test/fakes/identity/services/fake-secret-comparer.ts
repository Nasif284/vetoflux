import type { SecretComparer } from "../../../../src/modules/identity/application/ports/services/secret-comparer.port.ts";

// Plain `===` (the real one is constant-time), recording each call to prove the port was used.
export class FakeSecretComparer implements SecretComparer {
  readonly comparisons: [string, string][] = [];

  equal(a: string, b: string): boolean {
    this.comparisons.push([a, b]);
    return a === b;
  }
}
