import type { HttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  CreateInviteInput,
  CreateInviteRequest,
  CreateWorkspaceInput,
  CreateWorkspaceRequest,
  InviteResponse,
  MeResponse,
  MeSummary,
  WorkspaceDetail,
  WorkspaceResponse,
} from "../interfaces/workspaces.interfaces.ts";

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
  };
}

export type WorkspacesService = ReturnType<typeof createWorkspacesService>;
