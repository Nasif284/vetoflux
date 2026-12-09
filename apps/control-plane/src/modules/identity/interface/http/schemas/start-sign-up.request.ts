import { IsString, MaxLength } from "class-validator";

// The length cap stops oversized input at the edge; EmailAddress still checks the format.
export class StartSignUpRequest {
  @IsString()
  @MaxLength(254)
  email!: string;
}
