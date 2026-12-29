export interface IOAuthState {
  state: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  expiresAt: Date;
}

export interface IOAuthStateSealer {
  seal(state: IOAuthState): string;

  open(sealed: string): IOAuthState | null;
}
