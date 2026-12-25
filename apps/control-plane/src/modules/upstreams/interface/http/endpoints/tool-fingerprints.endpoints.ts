import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../../../shared/domain/enums/workspace-action.enum.ts";
import { UpstreamsMessages } from "../messages/upstreams.messages.ts";
import { ListToolFingerprintsRequest } from "../schemas/list-tool-fingerprints.request.ts";
import { ToolFingerprintResponseDoc } from "../schemas/tool-fingerprint.response.ts";
import { ToolResponseDoc } from "../schemas/tool.response.ts";
import { TOOL_ID_PARAM } from "./tools.endpoints.ts";

const FINGERPRINT_ID_PARAM: ApiParamOptions = {
  name: "fingerprintId",
  schema: { type: "string", pattern: "^fp_[0-9a-f-]{36}$" },
};

const READ = Access.workspace(WorkspaceActions.READ);
const MANAGE_AGENTS = Access.workspace(WorkspaceActions.MANAGE_AGENTS);

export const ToolFingerprintsEndpoints = {
  list: {
    access: READ,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOL_DEFINITIONS_RETRIEVED,
    params: [TOOL_ID_PARAM],
    query: ListToolFingerprintsRequest,
    response: ToolFingerprintResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  approve: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOL_DEFINITION_APPROVED,
    params: [TOOL_ID_PARAM, FINGERPRINT_ID_PARAM],
    response: ToolResponseDoc,
    description:
      "Only the definition the upstream serves now can be approved. A rejection is final. A " +
      "definition approved before can be approved again when the upstream goes back to it.",
    errors: [ErrorCodes.ALREADY_REVIEWED, ErrorCodes.CONFLICT],
  },
  reject: {
    access: MANAGE_AGENTS,
    status: HttpStatus.OK,
    message: UpstreamsMessages.TOOL_DEFINITION_REJECTED,
    params: [TOOL_ID_PARAM, FINGERPRINT_ID_PARAM],
    response: ToolResponseDoc,
    description: "The tool stays held. A review is final.",
    errors: [ErrorCodes.ALREADY_REVIEWED],
  },
} as const satisfies Record<string, EndpointOptions>;
