import { ApiProperty, ApiSchema } from "@nestjs/swagger";

export interface IProfileResponse {
  id: string;
  email: string;
  displayName: string;
  version: number;
}

@ApiSchema({ name: "ProfileResponse" })
export class ProfileResponseDoc implements IProfileResponse {
  @ApiProperty({ type: String, pattern: "^usr_[0-9a-f]{32}$" })
  id!: string;

  @ApiProperty({ type: String, format: "email" })
  email!: string;

  @ApiProperty({ type: String })
  displayName!: string;

  @ApiProperty({ type: "integer", minimum: 1 })
  version!: number;
}
