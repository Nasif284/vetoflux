import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface AccessTokenSigner {
  /**
   * Signs a short-lived access token for the user and session family. The adapter sets the
   * lifetime. `emailVerified` becomes the `email_verified` claim; false restricts the session.
   */
  sign(claims: {
    userId: UserId;
    sessionFamilyId: string;
    emailVerified: boolean;
  }): Promise<SignedAccessToken>;
}
