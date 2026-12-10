import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type InviteResponse, InviteResponseDoc } from "./invite.response.ts";

// One page of `GET /workspaces/{ws}/invites`. Pass `next_cursor` back as `?cursor=`; null on the
// last page.
export interface InvitePageResponse {
  items: InviteResponse[];
  next_cursor: string | null;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "InvitePageResponse" })
export class InvitePageResponseDoc implements InvitePageResponse {
  @ApiProperty({ type: [InviteResponseDoc] })
  items!: InviteResponseDoc[];

  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}
