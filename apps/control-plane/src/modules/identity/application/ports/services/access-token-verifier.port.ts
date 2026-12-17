import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface VerifiedAccessTokenClaims {
  userId: UserId;
  sessionFamilyId: string;
}

export type AccessTokenVerification =
  | { outcome: "valid"; claims: VerifiedAccessTokenClaims }
  | { outcome: "expired" }
  | { outcome: "invalid" };

export interface AccessTokenVerifier {
  verify(token: string): Promise<AccessTokenVerification>;
}
