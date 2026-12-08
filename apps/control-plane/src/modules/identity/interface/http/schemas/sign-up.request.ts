import { IsString } from "class-validator";

// Only the types are checked here; the domain value objects check lengths and formats, so the
// rules live in one place (EmailAddress, PlainPassword, DisplayName).
export class SignUpRequest {
  @IsString()
  email!: string;

  @IsString()
  password!: string;

  @IsString()
  display_name!: string;
}
