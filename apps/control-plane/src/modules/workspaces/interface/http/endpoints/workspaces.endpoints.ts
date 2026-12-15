import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";
import { IDEMPOTENCY_KEY_HEADER } from "../idempotency/idempotency-key.ts";
import { CreateWorkspaceRequest } from "../schemas/create-workspace.request.ts";
import { PageRequest } from "../schemas/page.request.ts";
import { WorkspacePageResponseDoc } from "../schemas/workspace-page.response.ts";
import { WorkspaceResponseDoc } from "../schemas/workspace.response.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";

export const WorkspacesEndpoints = {
  create: {
    access: Access.USER,
    status: HttpStatus.CREATED,
    message: WorkspacesMessages.WORKSPACE_CREATED,
    body: CreateWorkspaceRequest,
    headers: [IDEMPOTENCY_KEY_HEADER],
    response: WorkspaceResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
      ErrorCodes.RATE_LIMITED,
    ],
  },
  list: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: WorkspacesMessages.WORKSPACES_RETRIEVED,
    query: PageRequest,
    response: WorkspacePageResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  get: {
    access: Access.workspace(WorkspaceActions.READ),
    status: HttpStatus.OK,
    message: WorkspacesMessages.WORKSPACE_RETRIEVED,
    response: WorkspaceResponseDoc,
  },
} as const satisfies Record<string, EndpointOptions>;
