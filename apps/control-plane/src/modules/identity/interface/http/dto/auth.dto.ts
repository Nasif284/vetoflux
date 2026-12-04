import { IsString, Length, MaxLength } from "class-validator";

// Request bodies for the auth routes. These checks are only a first, cheap gate (type and an
// upper size bound, so no huge string reaches Argon2); the real rules live in the domain value
// objects (Email, PlainPassword, DisplayName), which every use case applies.
//
// The `!` on each field says "class-transformer fills this in"; the validation pipe refuses
// the body before any code can see a missing field.

export class SignUpBody {
  @IsString()
  @MaxLength(254)
  readonly email!: string;

  @IsString()
  @MaxLength(512)
  readonly password!: string;

  @IsString()
  @MaxLength(400)
  readonly display_name!: string;
}

export class SignInBody {
  @IsString()
  @MaxLength(254)
  readonly email!: string;

  @IsString()
  @MaxLength(512)
  readonly password!: string;
}

export class VerifyEmailBody {
  @IsString()
  @Length(1, 512)
  readonly token!: string;
}
