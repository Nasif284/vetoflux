import { ApiProperty, ApiSchema } from "@nestjs/swagger";

export interface UserResponse {
  // `usr_` + 32 lowercase hex digits (spec §12 Q14).
  id: string;
  email: string;
  displayName: string;
  // ISO 8601 UTC.
  emailVerifiedAt: string;
}

// Sign-up complete, login and refresh. The refresh token travels only in the cookie, never here.
export interface SessionResponse {
  user: UserResponse;
  accessToken: string;
  tokenType: "Bearer";
  // Whole seconds until the access token expires.
  expiresIn: number;
}

// The OpenAPI descriptions of the shapes above; `implements` keeps each in step with its shape.
@ApiSchema({ name: "UserResponse" })
export class UserResponseDoc implements UserResponse {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  displayName!: string;

  @ApiProperty({ type: String, format: "date-time" })
  emailVerifiedAt!: string;
}

@ApiSchema({ name: "SessionResponse" })
export class SessionResponseDoc implements SessionResponse {
  @ApiProperty({ type: UserResponseDoc })
  user!: UserResponseDoc;

  @ApiProperty({ type: String })
  accessToken!: string;

  @ApiProperty({ type: String, enum: ["Bearer"] })
  tokenType!: "Bearer";

  @ApiProperty({ type: "integer", minimum: 1 })
  expiresIn!: number;
}
