import { ApiSchema, OmitType } from "@nestjs/swagger";
import { type IMemberResponse, MemberResponseDoc } from "./member.response.ts";

export type MemberRoleResponse = Omit<IMemberResponse, "email" | "displayName" | "invitedBy">;

@ApiSchema({ name: "MemberRoleResponse" })
export class MemberRoleResponseDoc
  extends OmitType(MemberResponseDoc, ["email", "displayName", "invitedBy"] as const)
  implements MemberRoleResponse {}
