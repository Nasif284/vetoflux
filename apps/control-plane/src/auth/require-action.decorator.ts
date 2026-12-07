import { SetMetadata } from "@nestjs/common";
import type { WorkspaceAction } from "../modules/identity/index.ts";
import { REQUIRED_ACTION_KEY } from "./route-rule.ts";

/**
 * The route acts on the workspace in its `:ws` path parameter, and the signed-in user's role
 * there must allow `action` (api.md Roles). Checked by WorkspaceRoleGuard on every request.
 */
export const RequireAction = (action: WorkspaceAction): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRED_ACTION_KEY, action);
