import type { components } from "../../../shared/api-client/schema.gen.ts";
import type { WorkspaceRole } from "../../workspaces/index.ts";

export type MemberResponse = components["schemas"]["MemberResponse"];
export type MemberResponsePage = components["schemas"]["MemberResponsePage"];
export type PageMeta = components["schemas"]["PageMeta"];

export interface MemberSummary {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: WorkspaceRole;
  readonly version: number;
  readonly joinedAt: string;
}

export interface MembersPageData {
  readonly items: readonly MemberSummary[];
  readonly meta: PageMeta;
}
