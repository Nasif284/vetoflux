import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type { IMemberProfile } from "../../../application/ports/repositories/member-profile.repository.port.ts";
import type { IChangeMemberRoleResult } from "../../../application/ports/use-cases/members/change-member-role.use-case.port.ts";
import type { IListMembersResult } from "../../../application/ports/use-cases/members/list-members.use-case.port.ts";
import { toPublicMemberId } from "../ids/member-id.ts";
import type { MemberRoleResponse } from "../schemas/member-role.response.ts";
import type { IMemberResponse } from "../schemas/member.response.ts";

export function toPublicUserId(uuid: string): string {
  return `usr_${uuid.replaceAll("-", "").toLowerCase()}`;
}

export function toMemberResponse(profile: IMemberProfile): IMemberResponse {
  return {
    id: toPublicMemberId(profile.membershipId.value),
    userId: toPublicUserId(profile.userId.value),
    email: profile.email.value,
    displayName: profile.displayName,
    role: profile.role.value,
    version: profile.version,
    joinedAt: profile.joinedAt.toISOString(),
    invitedBy:
      profile.invitedBy === null
        ? null
        : {
            userId: toPublicUserId(profile.invitedBy.userId.value),
            displayName: profile.invitedBy.displayName,
          },
  };
}

export function toMemberPage(result: IListMembersResult): IPage<IMemberResponse> {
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

export function toChangedMemberResponse(result: IChangeMemberRoleResult): MemberRoleResponse {
  return {
    id: toPublicMemberId(result.membershipId),
    userId: toPublicUserId(result.userId),
    role: result.role,
    version: result.version,
    joinedAt: result.joinedAt.toISOString(),
  };
}
