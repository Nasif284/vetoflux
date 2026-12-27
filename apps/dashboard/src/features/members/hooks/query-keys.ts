import { workspacesQueryKeys } from "../../workspaces/index.ts";

export const membersQueryKeys = {
  members: (workspaceId: string, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "members", { page }] as const,
  membersAll: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "members"] as const,
  memberNames: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "members", "names"] as const,
  invites: (workspaceId: string, page: number) =>
    [...workspacesQueryKeys.scope(workspaceId), "invites", { page }] as const,
  invitesAll: (workspaceId: string) =>
    [...workspacesQueryKeys.scope(workspaceId), "invites"] as const,
};
