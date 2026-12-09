import { IsString, MaxLength } from "class-validator";

// Length caps stop oversized input at the edge, before any hashing; PlainPassword and
// DisplayName still hold the real rules. The token is 32 random bytes in base64url: 43 characters.
export class CompleteSignUpRequest {
  @IsString()
  @MaxLength(43)
  token!: string;

  @IsString()
  @MaxLength(128)
  password!: string;

  @IsString()
  @MaxLength(100)
  display_name!: string;
}
