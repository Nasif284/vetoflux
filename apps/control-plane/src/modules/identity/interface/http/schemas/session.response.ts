import { ApiProperty, ApiSchema } from "@nestjs/swagger";

export interface UserResponse {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: string;
}

export interface SessionResponse {
  user: UserResponse;
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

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
