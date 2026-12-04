import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import {
  signedInUserOf,
  workspaceAccessOf,
  type SignedInUser,
  type WorkspaceAccess,
} from "./request-auth.ts";

/** The signed-in user. For @SignedIn() and @RequireAction() routes. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SignedInUser =>
    signedInUserOf(context.switchToHttp().getRequest<object>()),
);

/** The user, workspace and role. For @RequireAction() routes only. */
export const CurrentWorkspace = createParamDecorator(
  (_data: unknown, context: ExecutionContext): WorkspaceAccess =>
    workspaceAccessOf(context.switchToHttp().getRequest<object>()),
);
