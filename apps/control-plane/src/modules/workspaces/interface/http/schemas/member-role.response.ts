import { ApiSchema, OmitType } from "@nestjs/swagger";
import { type MemberResponse, MemberResponseDoc } from "./member.response.ts";

// The answer to a role change: the member without email and display name, which the change
// neither reads nor alters.
export type MemberRoleResponse = Omit<MemberResponse, "email" | "display_name">;

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "MemberRoleResponse" })
export class MemberRoleResponseDoc
  extends OmitType(MemberResponseDoc, ["email", "display_name"] as const)
  implements MemberRoleResponse {}
