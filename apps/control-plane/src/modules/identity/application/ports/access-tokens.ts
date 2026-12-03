/** A short-lived access token (15 minutes, api.md) and when it stops working. */
export interface IssuedAccessToken {
  readonly token: string;
  readonly expiresAt: Date;
}

export interface AccessTokenIssuer {
  issue(input: { userId: string; now: Date }): Promise<IssuedAccessToken>;
}

/**
 * What checking an access token found. `invalid` covers every other failure (bad signature,
 * wrong algorithm, issuer, audience or type, malformed), so the caller cannot tell them apart.
 */
export type AccessTokenCheck =
  | { readonly status: "valid"; readonly userId: string }
  | { readonly status: "expired" }
  | { readonly status: "invalid" };

export interface AccessTokenVerifier {
  /** Never throws for a bad token: it returns `invalid`. */
  verify(token: string, now: Date): Promise<AccessTokenCheck>;
}
