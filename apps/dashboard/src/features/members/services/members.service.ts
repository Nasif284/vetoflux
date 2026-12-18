import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  MemberResponse,
  MemberResponsePage,
  MembersPageData,
  MemberSummary,
} from "../interfaces/members.interfaces.ts";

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
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
