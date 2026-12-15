import { HttpStatus } from "@nestjs/common";
import type { ApiParamOptions } from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";
import { ChangeMemberRoleRequest } from "../schemas/change-member-role.request.ts";
import { MemberResponseDoc } from "../schemas/member.response.ts";
import { MemberRoleResponseDoc } from "../schemas/member-role.response.ts";
import { PageRequest } from "../schemas/page.request.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";

const MEMBER_ID_PARAM: ApiParamOptions = {
  name: "member_id",
  schema: { type: "string", pattern: "^mem_[0-9a-f-]{36}$" },
};

// The guard checks {ws}; the use cases apply the owner rules.
export const MembersEndpoints = {
  list: {
    access: Access.workspace(WorkspaceActions.READ),
    status: HttpStatus.OK,
    message: WorkspacesMessages.MEMBERS_RETRIEVED,
    query: PageRequest,
    response: MemberResponseDoc,
    list: true,
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  changeRole: {
    access: Access.workspace(WorkspaceActions.MANAGE_MEMBERS),
    status: HttpStatus.OK,
    message: WorkspacesMessages.MEMBER_ROLE_CHANGED,
    params: [MEMBER_ID_PARAM],
    body: ChangeMemberRoleRequest,
    response: MemberRoleResponseDoc,
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.VERSION_CONFLICT,
      ErrorCodes.LAST_OWNER,
    ],
  },
  remove: {
    access: Access.workspace(WorkspaceActions.MANAGE_MEMBERS),
    status: HttpStatus.OK,
    message: WorkspacesMessages.MEMBER_REMOVED,
    params: [MEMBER_ID_PARAM],
    errors: [ErrorCodes.LAST_OWNER],
  },
} as const satisfies Record<string, EndpointOptions>;
