import { ReturnPath } from "../../domain/value-objects/return-path.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { GoogleIdentity } from "../ports/services/google-identity.port.ts";
import type { OAuthStateSealer } from "../ports/services/oauth-state-sealer.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PkceGenerator } from "../ports/services/pkce-generator.port.ts";
import {
  OAUTH_STATE_LIFETIME_MINUTES,
  type StartGoogleSignIn,
  type StartGoogleSignInInput,
  type StartGoogleSignInResult,
} from "../ports/use-cases/start-google-sign-in.use-case.port.ts";

const MS_PER_MINUTE = 60_000;

export class StartGoogleSignInUseCase implements StartGoogleSignIn {
  readonly #google: GoogleIdentity;
  readonly #pkce: PkceGenerator;
  readonly #sealer: OAuthStateSealer;
  readonly #tokens: OpaqueTokenFactory;
  readonly #clock: Clock;

  constructor(deps: {
    google: GoogleIdentity;
    pkce: PkceGenerator;
    sealer: OAuthStateSealer;
    tokens: OpaqueTokenFactory;
    clock: Clock;
  }) {
    this.#google = deps.google;
    this.#pkce = deps.pkce;
    this.#sealer = deps.sealer;
    this.#tokens = deps.tokens;
    this.#clock = deps.clock;
  }

  async execute(input: StartGoogleSignInInput): Promise<StartGoogleSignInResult> {
    // Security: check the return path first, so an open redirect never reaches Google.
    const returnTo = ReturnPath.create(input.returnTo);

    // Security: fresh 256-bit `state` (login CSRF) and `nonce` (ID token replay).
    const state = this.#tokens.create().value;
    const nonce = this.#tokens.create().value;
    const pkce = this.#pkce.create();
    const expiresAt = new Date(
      this.#clock.now().getTime() + OAUTH_STATE_LIFETIME_MINUTES * MS_PER_MINUTE,
    );

    // Security: the PKCE verifier goes only into the sealed cookie; Google sees the challenge.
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
