export interface GetUserProfileInput {
  userId: string;
}

export interface GetUserProfileResult {
  userId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface GetUserProfile {
  execute(input: GetUserProfileInput): Promise<GetUserProfileResult | null>;
}

export const GET_USER_PROFILE = Symbol("GetUserProfile");
