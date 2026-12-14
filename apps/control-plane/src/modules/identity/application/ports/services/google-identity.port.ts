export interface GoogleProfile {
  /** Google's stable account ID (`sub`); the email can change, this cannot. */
  subject: string;
  email: string;
  /** Google's `email_verified` claim, exactly as Google sent it. */
  emailVerified: boolean;
  /** The `name` claim, or null when Google sent none. Not validated yet. */
  name: string | null;
}

/**
 * `rejected`: Google refused the code, or the ID token failed a check (signature, issuer,
 * audience, expiry, nonce). A network failure or timeout is not a rejection: the adapter throws
 * `DomainError("VF_DEPENDENCY_UNAVAILABLE")`.
 */
export type GoogleCodeExchange =
  | { outcome: "verified"; profile: GoogleProfile }
  | { outcome: "rejected" };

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

  /** Exchanges the callback's code with the PKCE verifier and checks the ID token's nonce. */
  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    nonce: string;
    iss?: string | null;
  }): Promise<GoogleCodeExchange>;
}
