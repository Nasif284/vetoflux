import { ApiSchema, OmitType } from "@nestjs/swagger";
import { type MemberResponse, MemberResponseDoc } from "./member.response.ts";

// A role change answer: the member without email and display name, which it does not touch.
export type MemberRoleResponse = Omit<MemberResponse, "email" | "displayName">;

// The OpenAPI description of the shape above; `implements` keeps the two in step.
@ApiSchema({ name: "MemberRoleResponse" })
export class MemberRoleResponseDoc
  extends OmitType(MemberResponseDoc, ["email", "displayName"] as const)
  implements MemberRoleResponse {}
