export interface GoogleIdentity {
  /**
   * Google's authorization URL for this sign-in attempt. `redirect_uri`, client ID and scopes
   * come from the adapter's config. Async because the adapter may first fetch Google's discovery
   * document.
   */
  authorizationUrl(params: {
    state: string;
    nonce: string;
    /** The S256 PKCE challenge; the verifier never leaves our side. */
    codeChallenge: string;
  }): Promise<string>;
}
