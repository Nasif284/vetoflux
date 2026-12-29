import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IVerifiedAccessTokenClaims {
  userId: UserId;
  sessionFamilyId: string;
}

export type AccessTokenVerification =
  | { outcome: "valid"; claims: IVerifiedAccessTokenClaims }
  | { outcome: "expired" }
  | { outcome: "invalid" };

export interface IAccessTokenVerifier {
  verify(token: string): Promise<AccessTokenVerification>;
}
