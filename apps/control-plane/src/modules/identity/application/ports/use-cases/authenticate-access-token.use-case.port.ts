import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface AuthenticateAccessTokenInput {
  /** The bearer token from the Authorization header. */
  token: string;
}

export interface AuthenticatedUser {
  userId: UserId;
  sessionFamilyId: string;
}

export interface AuthenticateAccessToken {
  execute(input: AuthenticateAccessTokenInput): Promise<AuthenticatedUser>;
}

export const AUTHENTICATE_ACCESS_TOKEN = Symbol("AuthenticateAccessToken");
