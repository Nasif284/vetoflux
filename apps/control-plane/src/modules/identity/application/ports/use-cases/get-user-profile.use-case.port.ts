export interface IGetUserProfileInput {
  userId: string;
}

export interface IGetUserProfileResult {
  userId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface IGetUserProfile {
  execute(input: IGetUserProfileInput): Promise<IGetUserProfileResult | null>;
}

export const GET_USER_PROFILE = Symbol("GetUserProfile");
