import { HttpStatus } from "@nestjs/common";
import { ErrorCodes } from "@vetoflux/errors";
import {
  Access,
  type EndpointOptions,
} from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { GoogleCallbackRequest } from "../schemas/google-callback.request.ts";
import { StartGoogleSignInRequest } from "../schemas/start-google-sign-in.request.ts";

export const GoogleAuthEndpoints = {
  start: {
    access: Access.PUBLIC,
    raw: true,
    status: HttpStatus.FOUND,
    redirect: true,
    query: StartGoogleSignInRequest,
    description: "To Google's sign-in page; sets the OAuth state cookie.",
    errors: [ErrorCodes.VALIDATION_FAILED],
  },
  callback: {
    access: Access.PUBLIC,
    raw: true,
    status: HttpStatus.FOUND,
    redirect: true,
    query: GoogleCallbackRequest,
    description:
      "To the dashboard with the refresh cookie set, or to `/login?error=<code>` with one of " +
      "VF_OAUTH_STATE_INVALID, VF_OAUTH_EMAIL_UNVERIFIED, VF_DEPENDENCY_UNAVAILABLE, " +
      "VF_UNAUTHENTICATED.",
  },
} as const satisfies Record<string, EndpointOptions>;
