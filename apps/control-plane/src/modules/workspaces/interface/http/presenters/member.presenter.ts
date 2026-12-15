import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { MemberProfile } from "../../../application/ports/repositories/member-profile.repository.port.ts";
import type { ChangeMemberRoleResult } from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import type { ListMembersResult } from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import { toPublicMemberId } from "../ids/member-id.ts";
import type { MemberRoleResponse } from "../schemas/member-role.response.ts";
import type { MemberResponse } from "../schemas/member.response.ts";

/** `usr_` + the UUID's 32 lowercase hex digits, as identity gives it (s4-sign-in §12 Q14). */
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

export function toMemberPage(result: ListMembersResult): Page<MemberResponse> {
  return {
    data: result.items.map(toMemberResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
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
