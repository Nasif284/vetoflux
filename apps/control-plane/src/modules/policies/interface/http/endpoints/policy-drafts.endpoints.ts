import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { PoliciesMessages } from "../messages/policies.messages.ts";
import { CreateDraftRequest } from "../schemas/create-draft.request.ts";
import { DraftValidationResponseDoc } from "../schemas/draft-validation.response.ts";
import { PolicyVersionResponseDoc } from "../schemas/policy-version.response.ts";
import { PublishDraftRequest } from "../schemas/publish-draft.request.ts";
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
  validate: {
    access: MANAGE_POLICIES,
    status: HttpStatus.OK,
    message: PoliciesMessages.DRAFT_VALIDATED,
    response: DraftValidationResponseDoc,
    errors: [
      ErrorCodes.RULE_INVALID,
      ErrorCodes.VERSION_CONFLICT,
      ErrorCodes.RATE_LIMITED,
      ErrorCodes.DEPENDENCY_UNAVAILABLE,
    ],
  },
  publish: {
    access: MANAGE_POLICIES,
    status: HttpStatus.OK,
    message: PoliciesMessages.DRAFT_PUBLISHED,
    description: "Published. The gateway follows in a few seconds.",
    body: PublishDraftRequest,
    response: PolicyVersionResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.VERSION_CONFLICT,
      ErrorCodes.DRAFT_NOT_VALIDATED,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
