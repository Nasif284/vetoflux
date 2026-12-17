import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface SignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface AccessTokenSigner {
  sign(claims: { userId: UserId; sessionFamilyId: string }): Promise<SignedAccessToken>;
}
