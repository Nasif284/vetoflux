import type { SecretComparer } from "../../../../src/modules/identity/application/ports/services/secret-comparer.port.ts";

// Plain `===` (the real adapter is constant-time), and a record of every call so a test can
// prove a value was compared through the port.
export class FakeSecretComparer implements SecretComparer {
  readonly comparisons: [string, string][] = [];

  equal(a: string, b: string): boolean {
    this.comparisons.push([a, b]);
    return a === b;
  }
}
