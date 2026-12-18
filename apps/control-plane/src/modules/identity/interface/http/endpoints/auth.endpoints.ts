import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { CompleteSignUpRequest } from "../schemas/complete-sign-up.request.ts";
import { SessionResponseDoc } from "../../../../../shared/interface/http/responses/session.response.ts";
import { SignInRequest } from "../schemas/sign-in.request.ts";
import { StartSignUpRequest } from "../schemas/start-sign-up.request.ts";
import { IdentityMessages } from "../messages/identity.messages.ts";

export const AuthEndpoints = {
  startSignUp: {
    access: Access.PUBLIC,
    status: HttpStatus.ACCEPTED,
    message: IdentityMessages.SIGN_UP_STARTED,
    body: StartSignUpRequest,
    description: "Same answer whether or not the email has an account.",
    errors: [ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.RATE_LIMITED],
  },
  completeSignUp: {
    access: Access.PUBLIC,
    status: HttpStatus.CREATED,
    message: IdentityMessages.SIGN_UP_COMPLETED,
    body: CompleteSignUpRequest,
    response: SessionResponseDoc,
    description: "Also sets the refresh cookie.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.TOKEN_INVALID,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.CONFLICT,
    ],
  },
  login: {
    access: Access.PUBLIC,
    status: HttpStatus.OK,
    message: IdentityMessages.SIGNED_IN,
    body: SignInRequest,
    response: SessionResponseDoc,
    description: "Also sets the refresh cookie.",
    errors: [
      ErrorCodes.VALIDATION_FAILED,
      ErrorCodes.PAYLOAD_TOO_LARGE,
      ErrorCodes.INVALID_CREDENTIALS,
      ErrorCodes.ACCOUNT_LOCKED,
    ],
  },
  refresh: {
    access: Access.COOKIE,
    status: HttpStatus.OK,
    message: IdentityMessages.SESSION_REFRESHED,
    response: SessionResponseDoc,
    description: "Also rotates the refresh cookie.",
    errors: [ErrorCodes.UNAUTHENTICATED, ErrorCodes.REFRESH_REUSED, ErrorCodes.FORBIDDEN],
  },
  logout: {
    access: Access.COOKIE,
    status: HttpStatus.OK,
    message: IdentityMessages.SIGNED_OUT,
    description: "Also clears the refresh cookie.",
    errors: [ErrorCodes.UNAUTHENTICATED, ErrorCodes.FORBIDDEN],
  },
} as const satisfies Record<string, EndpointOptions>;
