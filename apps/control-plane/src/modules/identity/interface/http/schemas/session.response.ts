import { ApiProperty, ApiSchema } from "@nestjs/swagger";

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

// The OpenAPI descriptions of the shapes above; `implements` keeps each in step with its shape.
@ApiSchema({ name: "UserResponse" })
export class UserResponseDoc implements UserResponse {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  display_name!: string;

  @ApiProperty({ type: String, format: "date-time" })
  email_verified_at!: string;
}

@ApiSchema({ name: "SessionResponse" })
export class SessionResponseDoc implements SessionResponse {
  @ApiProperty({ type: UserResponseDoc })
  user!: UserResponseDoc;

  @ApiProperty({ type: String })
  access_token!: string;

  @ApiProperty({ type: String, enum: ["Bearer"] })
  token_type!: "Bearer";

  @ApiProperty({ type: "integer", minimum: 1 })
  expires_in!: number;
}
