import { IsString, MaxLength } from "class-validator";

export class AcceptInviteRequest {
  // A token is 43 base64url characters (256 bits); anything longer cannot be one. An empty or
  // unknown token fails as VF_TOKEN_INVALID in the use case.
  @IsString()
  @MaxLength(43)
  token!: string;
}
