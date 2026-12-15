// The `message` of each successful answer; errors carry theirs from workspaces.errors.ts.
export const WorkspacesMessages = Object.freeze({
  WORKSPACE_CREATED: "Workspace created.",
  WORKSPACES_RETRIEVED: "Workspaces retrieved.",
  WORKSPACE_RETRIEVED: "Workspace retrieved.",
  PROFILE_RETRIEVED: "Profile retrieved.",
  MEMBERS_RETRIEVED: "Members retrieved.",
  MEMBER_ROLE_CHANGED: "Member role changed.",
  MEMBER_REMOVED: "Member removed.",
  INVITES_RETRIEVED: "Invites retrieved.",
  INVITE_CREATED: "Invite created; the email is on its way.",
  INVITE_CANCELLED: "Invite cancelled.",
  INVITE_ACCEPTED: "Invite accepted.",
} as const);
