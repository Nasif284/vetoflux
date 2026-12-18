import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  AcceptInviteResponse,
  CreateInviteInput,
  CreateInviteRequest,
  CreateWorkspaceInput,
  CreateWorkspaceRequest,
  InviteResponse,
  MeResponse,
  MeSummary,
  MyInviteResponse,
  MyInviteResponsePage,
  MyInvitesPageData,
  MyInviteSummary,
  WorkspaceDetail,
  WorkspaceResponse,
} from "../interfaces/workspaces.interfaces.ts";

const INVITE_ID_PATTERN = /^inv_[0-9a-f-]{36}$/;

export function toMyInviteSummary(invite: MyInviteResponse): MyInviteSummary {
  return {
    id: invite.id,
    workspaceName: invite.workspaceName,
    inviterDisplayName: invite.inviterDisplayName,
    role: invite.role,
    expiresAt: invite.expiresAt,
  };
}

export function toMyInvitesPageData(page: MyInviteResponsePage): MyInvitesPageData {
  return {
    items: page.data.map(toMyInviteSummary),
    meta: page.meta,
  };
}

export function toMeSummary(response: MeResponse): MeSummary {
  return {
    user: {
      id: response.user.id,
      email: response.user.email,
      displayName: response.user.displayName,
    },
    workspaces: response.workspaces.map((workspace) => ({
      id: workspace.id,
      slug: workspace.slug,
      name: workspace.name,
      role: workspace.role,
    })),
  };
}

export function toWorkspaceDetail(response: WorkspaceResponse): WorkspaceDetail {
  return {
    id: response.id,
    slug: response.slug,
    name: response.name,
    status: response.status,
    timeZone: response.timeZone,
    myRole: response.myRole,
  };
}

export function createWorkspacesService(http: HttpClient) {
  return {
    async fetchMe(signal?: AbortSignal): Promise<MeSummary> {
      const response = await http.request<MeResponse>("/api/v1/me", { signal });
      return toMeSummary(response);
    },
    async getWorkspace(workspaceId: string, signal?: AbortSignal): Promise<WorkspaceDetail> {
      const response = await http.request<WorkspaceResponse>(`/api/v1/workspaces/${workspaceId}`, {
        signal,
      });
      return toWorkspaceDetail(response);
    },
    async createWorkspace(
      input: CreateWorkspaceInput,
      idempotencyKey: string,
    ): Promise<WorkspaceDetail> {
      const body: CreateWorkspaceRequest = {
        name: input.name.trim(),
        slug: input.slug,
        timeZone: input.timeZone,
      };
      const response = await http.request<WorkspaceResponse>("/api/v1/workspaces", {
        method: "POST",
        body,
        idempotencyKey,
      });
      return toWorkspaceDetail(response);
    },
    async createInvite(
      workspaceId: string,
      input: CreateInviteInput,
      idempotencyKey: string,
    ): Promise<InviteResponse> {
      const body: CreateInviteRequest = {
        email: input.email.trim(),
        role: input.role,
      };
      return http.request<InviteResponse>(`/api/v1/workspaces/${workspaceId}/invites`, {
        method: "POST",
        body,
        idempotencyKey,
      });
    },
    async listMyInvites(page: number, signal?: AbortSignal): Promise<MyInvitesPageData> {
      const response = await http.request<MyInviteResponsePage>(
        `/api/v1/me/invites?page=${String(page)}&limit=50`,
        { signal },
      );
      return toMyInvitesPageData(response);
    },
    async acceptMyInvite(inviteId: string): Promise<AcceptInviteResponse> {
      if (!INVITE_ID_PATTERN.test(inviteId)) {
        throw new Error("Invalid invite id");
      }
      return http.request<AcceptInviteResponse>(`/api/v1/me/invites/${inviteId}/accept`, {
        method: "POST",
      });
    },
  };
}

export type WorkspacesService = ReturnType<typeof createWorkspacesService>;
