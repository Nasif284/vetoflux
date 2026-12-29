export interface IUpdateUserProfileInput {
  userId: string;
  displayName: string;
  version: number;
}

export interface IUpdateUserProfileResult {
  userId: string;
  email: string;
  displayName: string;
  version: number;
}

export interface IUpdateUserProfile {
  execute(input: IUpdateUserProfileInput): Promise<IUpdateUserProfileResult>;
}

export const UPDATE_USER_PROFILE = Symbol("UpdateUserProfile");
