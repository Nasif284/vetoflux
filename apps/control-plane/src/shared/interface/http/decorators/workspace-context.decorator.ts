import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";
import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";
import { currentUserIdOf } from "./current-user-id.decorator.ts";
import type { IPrincipal } from "../guards/authentication.guard.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface IWorkspaceContext {
  workspaceId: WorkspaceId;
  userId: UserId;
}

interface IWorkspaceRequest {
  workspaceId?: string;
  principal?: IPrincipal;
}

function workspaceContextOf(request: IWorkspaceRequest): IWorkspaceContext {
  // Security: an empty string counts as absent, so no query ever runs without a workspace.
  if (request.workspaceId === undefined || request.workspaceId === "") {
    throw SharedErrors.currentWorkspaceMissing();
  }
  return {
    workspaceId: WorkspaceId.create(request.workspaceId),
    userId: currentUserIdOf(request),
  };
}

export const CurrentWorkspaceContext = createParamDecorator(
  (_data: unknown, context: ExecutionContext): IWorkspaceContext =>
    workspaceContextOf(context.switchToHttp().getRequest<IWorkspaceRequest>()),
);
