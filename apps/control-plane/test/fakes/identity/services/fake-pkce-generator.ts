import type {
  IPkceGenerator,
  IPkcePair,
} from "../../../../src/modules/identity/application/ports/services/pkce-generator.port.ts";

export class FakePkceGenerator implements IPkceGenerator {
  readonly issued: IPkcePair[] = [];

  create(): IPkcePair {
    const n = this.issued.length + 1;
    const pair = {
      verifier: `pkce-verifier-${String(n)}`,
      challenge: `pkce-challenge-${String(n)}`,
    };
    this.issued.push(pair);
    return { ...pair };
  }
}
