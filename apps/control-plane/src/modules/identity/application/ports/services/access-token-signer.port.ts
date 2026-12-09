import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface AccessTokenSigner {
  /** Signs a short-lived access token for the user and session family. The adapter sets the lifetime. */
  sign(claims: { userId: UserId; sessionFamilyId: string }): Promise<SignedAccessToken>;
}
