import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { PageRequest } from "../../../../../shared/interface/http/schemas/page.request.ts";
import { PoliciesMessages } from "../messages/policies.messages.ts";
import {
  PolicyVersionResponseDoc,
  PolicyVersionSummaryResponseDoc,
} from "../schemas/policy-version.response.ts";

const VERSION_NO_PARAM: ApiParamOptions = {
  name: "versionNo",
  schema: { type: "integer", minimum: 1 },
};

const READ = Access.workspace(WorkspaceActions.READ);

export const PolicyVersionsEndpoints = {
  getActive: {
    access: READ,
    status: HttpStatus.OK,
    message: PoliciesMessages.ACTIVE_RETRIEVED,
    response: PolicyVersionResponseDoc,
  },
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: PoliciesMessages.VERSIONS_RETRIEVED,
    query: PageRequest,
    response: PolicyVersionSummaryResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  get: {
    access: READ,
    status: HttpStatus.OK,
    message: PoliciesMessages.VERSION_RETRIEVED,
    params: [VERSION_NO_PARAM],
    response: PolicyVersionResponseDoc,
  },
} as const satisfies Record<string, EndpointOptions>;
