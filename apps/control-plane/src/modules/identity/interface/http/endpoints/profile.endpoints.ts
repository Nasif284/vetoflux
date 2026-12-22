import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { IdentityMessages } from "../messages/identity.messages.ts";
import { ProfileResponseDoc } from "../schemas/profile.response.ts";
import { UpdateProfileRequest } from "../schemas/update-profile.request.ts";

export const ProfileEndpoints = {
  update: {
    access: Access.USER,
    status: HttpStatus.OK,
    message: IdentityMessages.PROFILE_UPDATED,
    body: UpdateProfileRequest,
    response: ProfileResponseDoc,
    description: "The same name as stored answers 200 without writing, with the same version.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.VERSION_CONFLICT,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
