import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { PoliciesMessages } from "../messages/policies.messages.ts";
import { CreateDraftRequest } from "../schemas/create-draft.request.ts";
import { PolicyVersionResponseDoc } from "../schemas/policy-version.response.ts";
import { UpdateDraftRequest } from "../schemas/update-draft.request.ts";

const READ = Access.workspace(WorkspaceActions.READ);
const MANAGE_POLICIES = Access.workspace(WorkspaceActions.MANAGE_POLICIES);

export const PolicyDraftsEndpoints = {
  create: {
    access: MANAGE_POLICIES,
    status: HttpStatus.CREATED,
    message: PoliciesMessages.DRAFT_CREATED,
    body: CreateDraftRequest,
    response: PolicyVersionResponseDoc,
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.DRAFT_EXISTS],
  },
  get: {
    access: READ,
    status: HttpStatus.OK,
    message: PoliciesMessages.DRAFT_RETRIEVED,
    response: PolicyVersionResponseDoc,
  },
  update: {
    access: MANAGE_POLICIES,
    status: HttpStatus.OK,
    message: PoliciesMessages.DRAFT_UPDATED,
    body: UpdateDraftRequest,
    response: PolicyVersionResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.VERSION_CONFLICT,
    ],
  },
  discard: {
    access: MANAGE_POLICIES,
    status: HttpStatus.OK,
    message: PoliciesMessages.DRAFT_DISCARDED,
  },
} as const satisfies Record<string, EndpointOptions>;
