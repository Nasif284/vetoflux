import type { UserId } from "../../../../src/modules/identity/domain/value-objects/user-id.value-object.ts";
import type {
  AccessTokenSigner,
  SignedAccessToken,
} from "../../../../src/modules/identity/application/ports/services/access-token-signer.port.ts";
import type { Clock } from "../../../../src/modules/identity/application/ports/services/clock.port.ts";

export interface SignedClaims {
  userId: UserId;
  sessionFamilyId: string;
  emailVerified: boolean;
}

export class FakeAccessTokens implements AccessTokenSigner {
  readonly signed: SignedClaims[] = [];
  readonly #clock: Clock;
  readonly #ttlSeconds: number;
  #failure: Error | null = null;

  constructor(deps: { clock: Clock; ttlSeconds: number }) {
    this.#clock = deps.clock;
    this.#ttlSeconds = deps.ttlSeconds;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  sign(claims: SignedClaims): Promise<SignedAccessToken> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.signed.push(claims);
    const expiresAt = new Date(this.#clock.now().getTime() + this.#ttlSeconds * 1000);
    return Promise.resolve({ token: `access-token-${String(this.signed.length)}`, expiresAt });
  }
}
