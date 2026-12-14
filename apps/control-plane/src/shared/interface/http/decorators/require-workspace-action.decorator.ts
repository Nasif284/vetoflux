import { SetMetadata, type CustomDecorator } from "@nestjs/common";

export const WORKSPACE_ACTION_KEY = "vetoflux:workspaceAction";

/** Names a `{ws}` route's action for WorkspaceAccessGuard; a method's overrides its class's. */
export function RequireWorkspaceAction(action: string): CustomDecorator {
  return SetMetadata(WORKSPACE_ACTION_KEY, action);
}
