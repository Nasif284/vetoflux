export const ROUTES = {
  landing: "/",
  app: "/app",
  login: "/login",
  signUp: "/signup",
  completeSignUp: "/signup/complete",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  joinWorkspace: "/join",
  newWorkspace: "/new",
  inviteTeam: "/new/:slug/invite",
  workspace: "/w/:slug",
  workspaceMembers: "/w/:slug/settings/members",
  agents: "/w/:slug/agents",
  agent: "/w/:slug/agents/:agentId",
  upstreams: "/w/:slug/upstreams",
  addUpstream: "/w/:slug/upstreams/new",
  upstream: "/w/:slug/upstreams/:upstreamId",
  tools: "/w/:slug/tools",
  tool: "/w/:slug/tools/:toolId",
  acceptInvite: "/invite",
} as const;

export function newWorkspaceFromPath(slug?: string): string {
  if (slug === undefined || slug === "") {
    return ROUTES.newWorkspace;
  }
  return `${ROUTES.newWorkspace}?from=${encodeURIComponent(slug)}`;
}

export function inviteTeamPath(slug: string): string {
  return `/new/${slug}/invite`;
}

export function workspacePath(slug: string): string {
  return `/w/${slug}`;
}

export function workspaceMembersPath(slug: string): string {
  return `/w/${slug}/settings/members`;
}

export function agentsPath(slug: string): string {
  return `/w/${slug}/agents`;
}

export function agentPath(slug: string, agentId: string): string {
  return `/w/${slug}/agents/${agentId}`;
}

export function upstreamsPath(slug: string): string {
  return `/w/${slug}/upstreams`;
}

export function addUpstreamPath(slug: string): string {
  return `/w/${slug}/upstreams/new`;
}

export function upstreamPath(slug: string, upstreamId: string): string {
  return `/w/${slug}/upstreams/${upstreamId}`;
}

export function toolsPath(slug: string): string {
  return `/w/${slug}/tools`;
}

export function toolPath(slug: string, toolId: string): string {
  return `/w/${slug}/tools/${toolId}`;
}
