export const OAUTH_STATE_LIFETIME_MINUTES = 10;

export interface IStartGoogleSignInInput {
  returnTo: string;
}

export interface IStartGoogleSignInResult {
  authorizationUrl: string;
  sealedState: string;
  expiresAt: Date;
}

export interface IStartGoogleSignIn {
  execute(input: IStartGoogleSignInInput): Promise<IStartGoogleSignInResult>;
}

export const START_GOOGLE_SIGN_IN = Symbol("StartGoogleSignIn");
