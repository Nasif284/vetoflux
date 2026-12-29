import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IAuthenticateAccessTokenInput {
  token: string;
}

export interface IAuthenticatedUser {
  userId: UserId;
  sessionFamilyId: string;
}

export interface IAuthenticateAccessToken {
  execute(input: IAuthenticateAccessTokenInput): Promise<IAuthenticatedUser>;
}

export const AUTHENTICATE_ACCESS_TOKEN = Symbol("AuthenticateAccessToken");
