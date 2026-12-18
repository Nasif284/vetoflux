import { ApiSchema, OmitType } from "@nestjs/swagger";
import { type MemberResponse, MemberResponseDoc } from "./member.response.ts";

export type MemberRoleResponse = Omit<MemberResponse, "email" | "displayName" | "invitedBy">;

@ApiSchema({ name: "MemberRoleResponse" })
export class MemberRoleResponseDoc
  extends OmitType(MemberResponseDoc, ["email", "displayName", "invitedBy"] as const)
  implements MemberRoleResponse {}
