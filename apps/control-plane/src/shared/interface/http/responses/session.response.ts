import { ApiProperty, ApiSchema } from "@nestjs/swagger";

export interface IUserResponse {
  id: string;
  email: string;
  displayName: string;
  emailVerifiedAt: string;
}

export interface ISessionResponse {
  user: IUserResponse;
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

@ApiSchema({ name: "UserResponse" })
export class UserResponseDoc implements IUserResponse {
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
export class SessionResponseDoc implements ISessionResponse {
  @ApiProperty({ type: UserResponseDoc })
  user!: UserResponseDoc;

  @ApiProperty({ type: String })
  accessToken!: string;

  @ApiProperty({ type: String, enum: ["Bearer"] })
  tokenType!: "Bearer";

  @ApiProperty({ type: "integer", minimum: 1 })
  expiresIn!: number;
}
