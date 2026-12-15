import { HttpStatus } from "@nestjs/common";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { WorkspacesMessages } from "../messages/workspaces.messages.ts";
import { MeResponseDoc } from "../schemas/me.response.ts";

export const MeEndpoints = {
  get: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: WorkspacesMessages.PROFILE_RETRIEVED,
    response: MeResponseDoc,
  },
} as const satisfies Record<string, EndpointOptions>;
