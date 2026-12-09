import { ReturnPath } from "../../domain/value-objects/return-path.value-object.ts";
import type { Clock } from "../ports/services/clock.port.ts";
import type { GoogleIdentity } from "../ports/services/google-identity.port.ts";
import type { OAuthStateSealer } from "../ports/services/oauth-state-sealer.port.ts";
import type { OpaqueTokenFactory } from "../ports/services/opaque-token-factory.port.ts";
import type { PkceGenerator } from "../ports/services/pkce-generator.port.ts";

/** How long the user has to finish signing in at Google before the state cookie is refused. */
export const OAUTH_STATE_LIFETIME_MINUTES = 10;

const MS_PER_MINUTE = 60_000;

export interface StartGoogleSignInInput {
  /** Where the dashboard should land after sign-in, as sent in `return_to`. */
  returnTo: string;
}

export interface StartGoogleSignInResult {
  /** Where to redirect the browser. */
  authorizationUrl: string;
  /** The value for the state cookie. */
  sealedState: string;
  /** When the sealed state stops being accepted (also the cookie's expiry). */
  expiresAt: Date;
}

export class StartGoogleSignIn {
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
    // Security: check the return path before anything else, so an open-redirect attempt never
    // reaches Google or produces a state cookie.
    const returnTo = ReturnPath.create(input.returnTo);

    // Security: fresh 256-bit values; `state` ties the callback to this browser (login CSRF),
    // `nonce` ties the ID token to this attempt (replay).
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
