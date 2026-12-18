import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  ChangeMemberRoleInput,
  ChangeMemberRoleRequest,
  MemberResponse,
  MemberResponsePage,
  MemberRoleResponse,
  MembersPageData,
  MemberSummary,
} from "../interfaces/members.interfaces.ts";

const MEMBER_ID_PATTERN = /^mem_[0-9a-f-]{36}$/;

export function toMemberSummary(member: MemberResponse): MemberSummary {
  return {
    id: member.id,
    userId: member.userId,
    email: member.email,
    displayName: member.displayName,
    role: member.role,
    version: member.version,
    joinedAt: member.joinedAt,
  };
}

export function toMembersPageData(page: MemberResponsePage): MembersPageData {
  return {
    items: page.data.map(toMemberSummary),
    meta: page.meta,
  };
}

export function createMembersService(http: HttpClient) {
  return {
    async listMembers(
      workspaceId: string,
      page: number,
      signal?: AbortSignal,
    ): Promise<MembersPageData> {
      const response = await http.request<MemberResponsePage>(
        `/api/v1/workspaces/${workspaceId}/members?page=${String(page)}&limit=50`,
        { signal },
      );
      return toMembersPageData(response);
    },
    async changeMemberRole(
      workspaceId: string,
      input: ChangeMemberRoleInput,
    ): Promise<MemberRoleResponse> {
      if (!MEMBER_ID_PATTERN.test(input.memberId)) {
        throw new Error("Invalid member id");
      }
      const body: ChangeMemberRoleRequest = {
        role: input.role,
        version: input.version,
      };
      return http.request<MemberRoleResponse>(
        `/api/v1/workspaces/${workspaceId}/members/${input.memberId}`,
        {
          method: "PATCH",
          body,
        },
      );
    },
    async removeMember(workspaceId: string, memberId: string): Promise<void> {
      if (!MEMBER_ID_PATTERN.test(memberId)) {
        throw new Error("Invalid member id");
      }
      await http.request<undefined>(`/api/v1/workspaces/${workspaceId}/members/${memberId}`, {
        method: "DELETE",
      });
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
