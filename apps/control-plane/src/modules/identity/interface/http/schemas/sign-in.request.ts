import { IsString } from "class-validator";

// Only the types are checked here; EmailAddress and PlainPassword check the rest.
export class SignInRequest {
  @IsString()
  email!: string;

  @IsString()
  password!: string;
}
