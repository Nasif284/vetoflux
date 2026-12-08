import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";

/** The claims of an access token whose signature, issuer, audience and expiry all checked out. */
export interface VerifiedAccessTokenClaims {
  userId: UserId;
  sessionFamilyId: string;
  /** The `email_verified` claim; false means the session is restricted (spec §3.10). */
  emailVerified: boolean;
}

/**
 * The result of checking an access token. A failure says only whether the token expired or is
 * invalid for any other reason (bad signature, wrong algorithm, issuer or audience, malformed).
 */
export type AccessTokenVerification =
  | { outcome: "valid"; claims: VerifiedAccessTokenClaims }
  | { outcome: "expired" }
  | { outcome: "invalid" };

export interface AccessTokenVerifier {
  /** Checks a bearer token. Resolves with a failure outcome rather than throwing for a bad token. */
  verify(token: string): Promise<AccessTokenVerification>;
}
