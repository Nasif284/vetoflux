import { SetMetadata, type CustomDecorator } from "@nestjs/common";

export const WORKSPACE_ACTION_KEY = "vetoflux:workspaceAction";

export function RequireWorkspaceAction(action: string): CustomDecorator {
  return SetMetadata(WORKSPACE_ACTION_KEY, action);
}
