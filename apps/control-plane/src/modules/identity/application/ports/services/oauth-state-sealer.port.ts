export interface OAuthState {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  expiresAt: Date;
}

export interface OAuthStateSealer {
  seal(state: OAuthState): string;

  open(sealed: string): OAuthState | null;
}
