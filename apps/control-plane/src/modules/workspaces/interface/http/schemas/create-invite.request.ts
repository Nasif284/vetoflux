import { IsString, MaxLength } from "class-validator";

// The length caps stop oversized input at the edge; EmailAddress and InviteRole still check the
// content, and InviteRole refuses "owner". Anything not listed here is refused.
export class CreateInviteRequest {
  @IsString()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MaxLength(16)
  role!: string;
}
