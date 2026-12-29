import { ReturnPath } from "../../domain/value-objects/return-path.value-object.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IGoogleIdentity } from "../ports/services/google-identity.port.ts";
import type { IOAuthStateSealer } from "../ports/services/oauth-state-sealer.port.ts";
import type { IOpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { IPkceGenerator } from "../ports/services/pkce-generator.port.ts";
import {
  OAUTH_STATE_LIFETIME_MINUTES,
  type IStartGoogleSignIn,
  type IStartGoogleSignInInput,
  type IStartGoogleSignInResult,
} from "../ports/use-cases/start-google-sign-in.use-case.port.ts";

const MS_PER_MINUTE = 60_000;

export class StartGoogleSignInUseCase implements IStartGoogleSignIn {
  readonly #google: IGoogleIdentity;
  readonly #pkce: IPkceGenerator;
  readonly #sealer: IOAuthStateSealer;
  readonly #tokens: IOpaqueTokenFactory;
  readonly #clock: IClock;

  constructor(deps: {
    google: IGoogleIdentity;
    pkce: IPkceGenerator;
    sealer: IOAuthStateSealer;
    tokens: IOpaqueTokenFactory;
    clock: IClock;
  }) {
    this.#google = deps.google;
    this.#pkce = deps.pkce;
    this.#sealer = deps.sealer;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: IStartGoogleSignInInput): Promise<IStartGoogleSignInResult> {
    const returnTo = ReturnPath.create(input.returnTo);

    const state = this.#tokens.create().value;
    const nonce = this.#tokens.create().value;
    const pkce = this.#pkce.create();
    const expiresAt = new Date(
      this.#clock.now().getTime() + OAUTH_STATE_LIFETIME_MINUTES * MS_PER_MINUTE,
    );

    const sealedState = this.#sealer.seal({
      state,
      nonce,
      codeVerifier: pkce.verifier,
      returnTo: returnTo.value,
      expiresAt,
    });
    const authorizationUrl = await this.#google.authorizationUrl({
      state,
      nonce,
      codeChallenge: pkce.challenge,
    });

    return { authorizationUrl, sealedState, expiresAt };
  }
}
