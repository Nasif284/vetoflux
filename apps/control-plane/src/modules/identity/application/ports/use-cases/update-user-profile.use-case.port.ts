export interface UpdateUserProfileInput {
  userId: string;
  displayName: string;
  version: number;
}

export interface UpdateUserProfileResult {
  userId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface UpdateUserProfile {
  execute(input: UpdateUserProfileInput): Promise<UpdateUserProfileResult>;
}

export const UPDATE_USER_PROFILE = Symbol("UpdateUserProfile");
