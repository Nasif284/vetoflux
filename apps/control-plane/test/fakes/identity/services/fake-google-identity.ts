import type {
  GoogleCodeExchange,
  IGoogleIdentity,
} from "../../../../src/modules/identity/application/ports/services/google-identity.port.ts";

type AuthorizationRequest = Parameters<IGoogleIdentity["authorizationUrl"]>[0];
type ExchangeRequest = Parameters<IGoogleIdentity["exchangeCode"]>[0];

export class FakeGoogleIdentity implements IGoogleIdentity {
  readonly authorizationRequests: AuthorizationRequest[] = [];
  readonly exchangeRequests: ExchangeRequest[] = [];
  #answer: GoogleCodeExchange | null = null;
  #failure: Error | null = null;

  answerWith(exchange: GoogleCodeExchange): void {
    this.#answer = exchange;
    this.#failure = null;
  }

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
