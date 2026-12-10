import { ApiProperty, ApiSchema } from "@nestjs/swagger";
import { type MemberResponse, MemberResponseDoc } from "./member.response.ts";

// One page of `GET /workspaces/{ws}/members`. Pass `next_cursor` back as `?cursor=`; null on the
// last page.
export interface MemberPageResponse {
  items: MemberResponse[];
  next_cursor: string | null;
}

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "MemberPageResponse" })
export class MemberPageResponseDoc implements MemberPageResponse {
  @ApiProperty({ type: [MemberResponseDoc] })
  items!: MemberResponseDoc[];

  @ApiProperty({ type: String, nullable: true })
  next_cursor!: string | null;
}
