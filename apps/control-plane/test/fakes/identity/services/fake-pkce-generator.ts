import type {
  PkceGenerator,
  PkcePair,
} from "../../../../src/modules/identity/application/ports/services/pkce-generator.port.ts";

// Pair n is { verifier: "pkce-verifier-n", challenge: "pkce-challenge-n" }.
export class FakePkceGenerator implements PkceGenerator {
  readonly issued: PkcePair[] = [];

  create(): PkcePair {
    const n = this.issued.length + 1;
    const pair = {
      verifier: `pkce-verifier-${String(n)}`,
      challenge: `pkce-challenge-${String(n)}`,
    };
    this.issued.push(pair);
    return { ...pair };
  }
}
