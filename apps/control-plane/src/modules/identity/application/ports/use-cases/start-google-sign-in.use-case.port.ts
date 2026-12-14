/** How long the user has to finish signing in at Google before the state cookie is refused. */
export const OAUTH_STATE_LIFETIME_MINUTES = 10;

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

export interface StartGoogleSignIn {
  execute(input: StartGoogleSignInInput): Promise<StartGoogleSignInResult>;
}

export const START_GOOGLE_SIGN_IN = Symbol("StartGoogleSignIn");
