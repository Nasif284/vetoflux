import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  AcceptInviteResponse,
  ICreateInviteInput,
  CreateInviteRequest,
  ICreateWorkspaceInput,
  CreateWorkspaceRequest,
  InviteResponse,
  MeResponse,
  IMeSummary,
  MyInviteResponse,
  MyInviteResponsePage,
  IMyInvitesPageData,
  IMyInviteSummary,
  IWorkspaceDetail,
  WorkspaceResponse,
} from "../interfaces/workspaces.interfaces.ts";

const INVITE_ID_PATTERN = /^inv_[0-9a-f-]{36}$/;

export function toMyInviteSummary(invite: MyInviteResponse): IMyInviteSummary {
  return {
    id: invite.id,
    workspaceName: invite.workspaceName,
    inviterDisplayName: invite.inviterDisplayName,
    role: invite.role,
    expiresAt: invite.expiresAt,
  };
}

export function toMyInvitesPageData(page: MyInviteResponsePage): IMyInvitesPageData {
  return {
    items: page.data
      .filter((invite) => INVITE_ID_PATTERN.test(invite.id))
      .map(toMyInviteSummary),
    meta: page.meta,
  };
}

export function toMeSummary(response: MeResponse): IMeSummary {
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

export function toWorkspaceDetail(response: WorkspaceResponse): IWorkspaceDetail {
  return {
    id: response.id,
    slug: response.slug,
    name: response.name,
    status: response.status,
    timeZone: response.timeZone,
    myRole: response.myRole,
  };
}

export function createWorkspacesService(http: IHttpClient) {
  return {
    async fetchMe(signal?: AbortSignal): Promise<IMeSummary> {
      const response = await http.request<MeResponse>("/api/v1/me", { signal });
      return toMeSummary(response);
    },
    async getWorkspace(workspaceId: string, signal?: AbortSignal): Promise<IWorkspaceDetail> {
      const response = await http.request<WorkspaceResponse>(`/api/v1/workspaces/${workspaceId}`, {
        signal,
      });
      return toWorkspaceDetail(response);
    },
    async createWorkspace(
      input: ICreateWorkspaceInput,
      idempotencyKey: string,
    ): Promise<IWorkspaceDetail> {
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
      input: ICreateInviteInput,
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
    async listMyInvites(page: number, signal?: AbortSignal): Promise<IMyInvitesPageData> {
      const response = await http.request<MyInviteResponsePage>(
        `/api/v1/me/invites?page=${String(page)}&limit=50`,
        { signal },
      );
      return toMyInvitesPageData(response);
    },
    async acceptMyInvite(inviteId: string): Promise<AcceptInviteResponse> {
      return http.request<AcceptInviteResponse>(`/api/v1/me/invites/${inviteId}/accept`, {
        method: "POST",
      });
    },
  };
}

export type WorkspacesService = ReturnType<typeof createWorkspacesService>;
