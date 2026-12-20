export const workspacesQueryKeys = {
  me: ["account", "me"] as const,
  myInvites: (page: number) => ["account", "my-invites", { page }] as const,
  myInvitesAll: ["account", "my-invites"] as const,
  scope: (workspaceId: string) => ["w", workspaceId] as const,
  workspace: (workspaceId: string) => ["w", workspaceId, "workspace"] as const,
};
