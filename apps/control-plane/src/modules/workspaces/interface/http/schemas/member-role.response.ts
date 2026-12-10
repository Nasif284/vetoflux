import type { MemberResponse } from "./member.response.ts";

// The answer to a role change: the member without email and display name, which the change
// neither reads nor alters.
export type MemberRoleResponse = Omit<MemberResponse, "email" | "display_name">;
