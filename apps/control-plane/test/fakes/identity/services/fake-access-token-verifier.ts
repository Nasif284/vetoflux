import type {
  AccessTokenVerification,
  IAccessTokenVerifier,
  IVerifiedAccessTokenClaims,
} from "../../../../src/modules/identity/application/ports/services/access-token-verifier.port.ts";

export class FakeAccessTokenVerifier implements IAccessTokenVerifier {
  readonly verified: string[] = [];
  readonly #outcomes = new Map<string, AccessTokenVerification>();
  #failure: Error | null = null;

  accept(token: string, claims: IVerifiedAccessTokenClaims): void {
    this.#outcomes.set(token, { outcome: "valid", claims });
  }

  expire(token: string): void {
    this.#outcomes.set(token, { outcome: "expired" });
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  verify(token: string): Promise<AccessTokenVerification> {
    this.verified.push(token);
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#outcomes.get(token) ?? { outcome: "invalid" });
  }
}
