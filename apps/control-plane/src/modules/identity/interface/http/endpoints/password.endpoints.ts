import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { IdentityMessages } from "../messages/identity.messages.ts";
import { ForgotPasswordRequest } from "../schemas/forgot-password.request.ts";
import { ResetPasswordRequest } from "../schemas/reset-password.request.ts";

export const PasswordEndpoints = {
  forgot: {
    access: Access.PUBLIC,
    status: HttpStatus.ACCEPTED,
    message: IdentityMessages.PASSWORD_RESET_REQUESTED,
    body: ForgotPasswordRequest,
    description:
      "Same answer whether or not the email has an account. A 429 carries Retry-After in seconds.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.RATE_LIMITED,
      ErrorCodes.DEPENDENCY_UNAVAILABLE,
    ],
  },
  reset: {
    access: Access.PUBLIC,
    status: HttpStatus.OK,
    message: IdentityMessages.PASSWORD_RESET,
    body: ResetPasswordRequest,
    description:
      "Revokes every session of the account and clears the refresh cookie; does not sign in.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.TOKEN_INVALID,
      ErrorCodes.RATE_LIMITED,
      ErrorCodes.DEPENDENCY_UNAVAILABLE,
    ],
  },
} as const satisfies Record<string, EndpointOptions>;
