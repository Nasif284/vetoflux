import { ApiProperty } from "@nestjs/swagger";
import { IsString } from "class-validator";

export class SignInRequest {
  @ApiProperty({ type: String, format: "email" })
  @IsString()
  email!: string;

  @ApiProperty({ type: String, format: "password" })
  @IsString()
  password!: string;
}
