import { SetMetadata, type CustomDecorator } from "@nestjs/common";

export const WORKSPACE_ACTION_KEY = "vetoflux:workspaceAction";

/**
 * Names the action a `{ws}` route performs, so WorkspaceAccessGuard can check the caller's role.
 * On a method or a controller class; a method's action overrides its class's.
 */
export function RequireWorkspaceAction(action: string): CustomDecorator {
  return SetMetadata(WORKSPACE_ACTION_KEY, action);
}
