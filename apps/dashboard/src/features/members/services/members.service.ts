import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  IChangeMemberRoleInput,
  ChangeMemberRoleRequest,
  CreateInviteRequest,
  ICreateMemberInviteInput,
  InviteResponse,
  InviteResponsePage,
  IInvitesPageData,
  IInviteSummary,
  MemberResponse,
  MemberResponsePage,
  MemberRoleResponse,
  IMembersPageData,
  IMemberSummary,
} from "../interfaces/members.interfaces.ts";

const MEMBER_ID_PATTERN = /^mem_[0-9a-f-]{36}$/;
const INVITE_ID_PATTERN = /^inv_[0-9a-f-]{36}$/;

export function toMemberSummary(member: MemberResponse): IMemberSummary {
  return {
    id: member.id,
    userId: member.userId,
    email: member.email,
    displayName: member.displayName,
    role: member.role,
    version: member.version,
    joinedAt: member.joinedAt,
    invitedBy: member.invitedBy,
  };
}

export function toMembersPageData(page: MemberResponsePage): IMembersPageData {
  return {
    items: page.data.map(toMemberSummary),
    meta: page.meta,
  };
}

export function toInviteSummary(invite: InviteResponse): IInviteSummary {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    expired: invite.expired,
  };
}

export function toInvitesPageData(page: InviteResponsePage): IInvitesPageData {
  return {
    items: page.data.map(toInviteSummary),
    meta: page.meta,
  };
}

export function createMembersService(http: IHttpClient) {
  return {
    async listMembers(
      workspaceId: string,
      page: number,
      signal?: AbortSignal,
    ): Promise<IMembersPageData> {
      const response = await http.request<MemberResponsePage>(
        `/api/v1/workspaces/${workspaceId}/members?page=${String(page)}&limit=50`,
        { signal },
      );
      return toMembersPageData(response);
    },
    /** Every member of the workspace: user id to display name. */
    async listMemberNames(
      workspaceId: string,
      signal?: AbortSignal,
    ): Promise<ReadonlyMap<string, string>> {
      const names = new Map<string, string>();
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        const response = await http.request<MemberResponsePage>(
          `/api/v1/workspaces/${workspaceId}/members?page=${String(page)}&limit=100`,
          { signal },
        );
        for (const member of response.data) {
          names.set(member.userId, member.displayName);
        }
        totalPages = response.meta.totalPages;
      }
      return names;
    },
    async changeMemberRole(
      workspaceId: string,
      input: IChangeMemberRoleInput,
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
    async listInvites(
      workspaceId: string,
      page: number,
      signal?: AbortSignal,
    ): Promise<IInvitesPageData> {
      const response = await http.request<InviteResponsePage>(
        `/api/v1/workspaces/${workspaceId}/invites?status=open&page=${String(page)}&limit=50`,
        { signal },
      );
      return toInvitesPageData(response);
    },
    async createInvite(
      workspaceId: string,
      input: ICreateMemberInviteInput,
    ): Promise<IInviteSummary> {
      const body: CreateInviteRequest = {
        email: input.email,
        role: input.role,
      };
      const response = await http.request<InviteResponse>(
        `/api/v1/workspaces/${workspaceId}/invites`,
        {
          method: "POST",
          body,
          ...(input.idempotencyKey !== undefined
            ? { idempotencyKey: input.idempotencyKey }
            : {}),
        },
      );
      return toInviteSummary(response);
    },
    async cancelInvite(workspaceId: string, inviteId: string): Promise<void> {
      if (!INVITE_ID_PATTERN.test(inviteId)) {
        throw new Error("Invalid invite id");
      }
      await http.request<undefined>(`/api/v1/workspaces/${workspaceId}/invites/${inviteId}`, {
        method: "DELETE",
      });
    },
  };
}

export type MembersService = ReturnType<typeof createMembersService>;
