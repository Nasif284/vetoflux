import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ISignedAccessToken {
  token: string;
  expiresAt: Date;
}

export interface IAccessTokenSigner {
  sign(claims: { userId: UserId; sessionFamilyId: string }): Promise<ISignedAccessToken>;
}
