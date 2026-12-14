import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

/** The claims of an access token whose signature, issuer, audience and expiry all checked out. */
export interface VerifiedAccessTokenClaims {
  userId: UserId;
  sessionFamilyId: string;
}

/** A failure says only expired or invalid, never which check failed. */
export type AccessTokenVerification =
  | { outcome: "valid"; claims: VerifiedAccessTokenClaims }
  | { outcome: "expired" }
  | { outcome: "invalid" };

export interface AccessTokenVerifier {
  /** Checks a bearer token. Resolves with a failure outcome rather than throwing for a bad token. */
  verify(token: string): Promise<AccessTokenVerification>;
}
