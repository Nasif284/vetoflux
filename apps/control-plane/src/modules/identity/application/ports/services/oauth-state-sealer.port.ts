/** What the state cookie carries between the start of a Google sign-in and its callback. */
export interface OAuthState {
  state: string;
  nonce: string;
  codeVerifier: string;
  /** A path already checked by `ReturnPath`. */
  returnTo: string;
  /** The callback must refuse the state after this time. */
  expiresAt: Date;
}

export interface OAuthStateSealer {
  /** Encrypts and authenticates the state into a cookie-safe string. */
  seal(state: OAuthState): string;

  /** The state, or null when the value was changed, forged or cannot be read. Never throws. */
  open(sealed: string): OAuthState | null;
}
