import type {
  GoogleCodeExchange,
  GoogleIdentity,
} from "../../../../src/modules/identity/application/ports/services/google-identity.port.ts";

type AuthorizationRequest = Parameters<GoogleIdentity["authorizationUrl"]>[0];
type ExchangeRequest = Parameters<GoogleIdentity["exchangeCode"]>[0];

// Records every request. The code exchange answers what the test chose, and fails loudly when
// the test chose nothing.
export class FakeGoogleIdentity implements GoogleIdentity {
  readonly authorizationRequests: AuthorizationRequest[] = [];
  readonly exchangeRequests: ExchangeRequest[] = [];
  #answer: GoogleCodeExchange | null = null;
  #failure: Error | null = null;

  /** Answers every code exchange with `exchange`. */
  answerWith(exchange: GoogleCodeExchange): void {
    this.#answer = exchange;
    this.#failure = null;
  }

  /** Makes every code exchange reject with `error`, to act out a network failure. */
  failWith(error: Error): void {
    this.#failure = error;
  }

  authorizationUrl(params: AuthorizationRequest): Promise<string> {
    this.authorizationRequests.push({ ...params });
    const query = new URLSearchParams({
      state: params.state,
      nonce: params.nonce,
      code_challenge: params.codeChallenge,
    });
    return Promise.resolve(`https://accounts.google.test/auth?${query.toString()}`);
  }

  exchangeCode(params: ExchangeRequest): Promise<GoogleCodeExchange> {
    this.exchangeRequests.push({ ...params });
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    if (this.#answer === null) {
      return Promise.reject(new Error("no exchange answer set"));
    }
    return Promise.resolve(this.#answer);
  }
}
