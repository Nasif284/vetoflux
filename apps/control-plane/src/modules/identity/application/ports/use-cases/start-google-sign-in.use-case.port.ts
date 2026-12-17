export const OAUTH_STATE_LIFETIME_MINUTES = 10;

export interface StartGoogleSignInInput {
  returnTo: string;
}

export interface StartGoogleSignInResult {
  authorizationUrl: string;
  sealedState: string;
  expiresAt: Date;
}

export interface StartGoogleSignIn {
  execute(input: StartGoogleSignInInput): Promise<StartGoogleSignInResult>;
}

export const START_GOOGLE_SIGN_IN = Symbol("StartGoogleSignIn");
