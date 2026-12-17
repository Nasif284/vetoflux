import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { SharedErrors } from "../../../../../shared/domain/errors/shared.errors.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { currentUserIdOf } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface WorkspaceContext {
  workspaceId: WorkspaceId;
  userId: UserId;
}

interface WorkspaceRequest {
  workspaceId?: string;
  principal?: Principal;
}

function workspaceContextOf(request: WorkspaceRequest): WorkspaceContext {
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
  (_data: unknown, context: ExecutionContext): WorkspaceContext =>
    workspaceContextOf(context.switchToHttp().getRequest<WorkspaceRequest>()),
);
