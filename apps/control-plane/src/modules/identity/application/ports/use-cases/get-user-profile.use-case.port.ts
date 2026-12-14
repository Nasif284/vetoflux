export interface GetUserProfileInput {
  userId: string;
}

// Plain strings: other modules read this through identity's index.ts, never identity's domain.
export interface GetUserProfileResult {
  userId: string;
  email: string;
  displayName: string;
}

export interface GetUserProfile {
  execute(input: GetUserProfileInput): Promise<GetUserProfileResult | null>;
}

export const GET_USER_PROFILE = Symbol("GetUserProfile");
