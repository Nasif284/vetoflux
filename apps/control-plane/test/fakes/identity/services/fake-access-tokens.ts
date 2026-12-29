import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type {
  IAccessTokenSigner,
  ISignedAccessToken,
} from "../../../../src/modules/identity/application/ports/services/access-token-signer.port.ts";
import type { IClock } from "../../../../src/modules/identity/application/ports/services/clock.port.ts";

export interface ISignedClaims {
  userId: UserId;
  sessionFamilyId: string;
}

export class FakeAccessTokens implements IAccessTokenSigner {
  readonly signed: ISignedClaims[] = [];
  readonly #clock: IClock;
  readonly #ttlSeconds: number;
  #failure: Error | null = null;

  constructor(deps: { clock: IClock; ttlSeconds: number }) {
    this.#clock = deps.clock;
    this.#ttlSeconds = deps.ttlSeconds;
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  sign(claims: ISignedClaims): Promise<ISignedAccessToken> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    this.signed.push(claims);
    const expiresAt = new Date(this.#clock.now().getTime() + this.#ttlSeconds * 1000);
    return Promise.resolve({ token: `access-token-${String(this.signed.length)}`, expiresAt });
  }
}
