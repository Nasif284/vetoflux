export interface UserResponse {
  // `usr_` + 32 lowercase hex digits (spec §12 Q14).
  id: string;
  email: string;
  display_name: string;
  // ISO 8601 UTC.
  email_verified_at: string;
}

// Sign-up complete, login and refresh. The refresh token travels only in the cookie, never here.
export interface SessionResponse {
  user: UserResponse;
  access_token: string;
  token_type: "Bearer";
  // Whole seconds until the access token expires.
  expires_in: number;
}
