import type { MemberProfile } from "../../../application/ports/repositories/member-profile.repository.port.ts";
import type { ChangeMemberRoleResult } from "../../../application/use-cases/members/change-member-role.use-case.ts";
import type { ListMembersResult } from "../../../application/use-cases/members/list-members.use-case.ts";
import { toPublicMemberId } from "../ids/member-id.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import type { MemberPageResponse } from "../schemas/member-page.response.ts";
import type { MemberRoleResponse } from "../schemas/member-role.response.ts";
import type { MemberResponse } from "../schemas/member.response.ts";

/**
 * `usr_` + the UUID's 32 hex digits, lowercase and without dashes: the same public id identity
 * gives a user (docs/specs/s4-sign-in.md §12 Q14).
 */
export function toPublicUserId(uuid: string): string {
  return `usr_${uuid.replaceAll("-", "").toLowerCase()}`;
}

// Security: fields are listed one by one, so nothing else about a user reaches the response.
export function toMemberResponse(profile: MemberProfile): MemberResponse {
  return {
    id: toPublicMemberId(profile.membershipId.value),
    user_id: toPublicUserId(profile.userId.value),
    email: profile.email.value,
    display_name: profile.displayName,
    role: profile.role.value,
    version: profile.version,
    joined_at: profile.joinedAt.toISOString(),
  };
}

export function toMemberPageResponse(result: ListMembersResult): MemberPageResponse {
  return {
    items: result.items.map(toMemberResponse),
    next_cursor: result.nextCursor === null ? null : encodeCursor(result.nextCursor),
  };
}

export function toChangedMemberResponse(result: ChangeMemberRoleResult): MemberRoleResponse {
  return {
    id: toPublicMemberId(result.membershipId),
    user_id: toPublicUserId(result.userId),
    role: result.role,
    version: result.version,
    joined_at: result.joinedAt.toISOString(),
  };
}
