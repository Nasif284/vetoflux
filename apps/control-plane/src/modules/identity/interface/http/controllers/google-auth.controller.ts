import { ApiFoundResponse, ApiQuery, ApiTags } from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, Get, Inject, Redirect, Req, Res } from "@nestjs/common";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  COMPLETE_GOOGLE_SIGN_IN,
  type CompleteGoogleSignIn,
} from "../../../application/ports/use-cases/complete-google-sign-in.use-case.port.ts";
import {
  START_GOOGLE_SIGN_IN,
  type StartGoogleSignIn,
} from "../../../application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import {
  clearOAuthStateCookie,
  readOAuthStateCookie,
  setOAuthStateCookie,
} from "../cookies/oauth-state.cookie.ts";
import {
  type CookieReply,
  type CookieRequest,
  setRefreshCookie,
} from "../cookies/refresh-token.cookie.ts";
import { GoogleCallbackRequest } from "../schemas/google-callback.request.ts";
import { StartGoogleSignInRequest } from "../schemas/start-google-sign-in.request.ts";

export const GOOGLE_HTTP_OPTIONS = Symbol("GoogleHttpOptions");

export interface GoogleHttpOptions {
  // `DASHBOARD_ORIGIN`; the callback redirects only there.
  dashboardOrigin: string;
}

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface CallbackRequest extends CookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

interface RedirectTo {
  url: string;
}

// Refusals the login page explains; anything else reaches the error filter as a 500 (§12 Q8).
const REDIRECTED_CODES: ReadonlySet<string> = new Set([
  ErrorCodes.OAUTH_STATE_INVALID,
  ErrorCodes.OAUTH_EMAIL_UNVERIFIED,
  ErrorCodes.DEPENDENCY_UNAVAILABLE,
  ErrorCodes.UNAUTHENTICATED,
]);

@ApiTags("auth")
@Public()
@Controller("auth/google")
export class GoogleAuthController {
  readonly #start: StartGoogleSignIn;
  readonly #complete: CompleteGoogleSignIn;
  readonly #options: GoogleHttpOptions;

  constructor(
    @Inject(START_GOOGLE_SIGN_IN) start: StartGoogleSignIn,
    @Inject(COMPLETE_GOOGLE_SIGN_IN) complete: CompleteGoogleSignIn,
    @Inject(GOOGLE_HTTP_OPTIONS) options: GoogleHttpOptions,
  ) {
    this.#start = start;
    this.#complete = complete;
    this.#options = options;
  }

  @Get("start")
  @Redirect()
  @ApiQuery({ type: StartGoogleSignInRequest })
  @ApiFoundResponse({ description: "To Google's sign-in page; sets the OAuth state cookie." })
  @ApiErrors(ErrorCodes.VALIDATION_FAILED)
  async start(
    @ValidQuery(StartGoogleSignInRequest) query: StartGoogleSignInRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<RedirectTo> {
    const { authorizationUrl, sealedState } = await this.#start.execute({
      returnTo: query.return_to ?? "/",
    });
    setOAuthStateCookie(reply, sealedState);
    // Security: Google's authorization endpoint, built from config, never from the request.
    return { url: authorizationUrl }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
  }

  @Get("callback")
  @Redirect()
  @ApiQuery({ type: GoogleCallbackRequest })
  @ApiFoundResponse({
    description:
      "To the dashboard with the refresh cookie set, or to `/login?error=<code>` with one of " +
      "VF_OAUTH_STATE_INVALID, VF_OAUTH_EMAIL_UNVERIFIED, VF_DEPENDENCY_UNAVAILABLE, " +
      "VF_UNAUTHENTICATED.",
  })
  @ApiErrors()
  async callback(
    @ValidQuery(GoogleCallbackRequest) query: GoogleCallbackRequest,
    @Req() request: CallbackRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<RedirectTo> {
    // Security: a state is good for one callback only, whatever happens next.
    clearOAuthStateCookie(reply);

    // Google sends `error` (e.g. access_denied) instead of a code; same refusal as a bad code.
    if (query.error !== undefined || query.code === undefined || query.state === undefined) {
      return this.#loginWithError(ErrorCodes.OAUTH_STATE_INVALID);
    }
    try {
      const userAgent = request.headers["user-agent"];
      const { session, returnTo } = await this.#complete.execute({
        code: query.code,
        state: query.state,
        iss: query.iss ?? null,
        sealedState: readOAuthStateCookie(request),
        ip: request.ip === "" ? null : request.ip,
        userAgent: typeof userAgent === "string" && userAgent !== "" ? userAgent : null,
      });
      setRefreshCookie(reply, session.refreshToken.value);
      // Security: no token in the URL; returnTo passed ReturnPath, so it stays on the dashboard.
      return { url: `${this.#options.dashboardOrigin}${returnTo}` }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
    } catch (error) {
      if (error instanceof DomainError && REDIRECTED_CODES.has(error.code)) {
        return this.#loginWithError(error.code);
      }
      throw error;
    }
  }

  // Security: only the code, never Google's text, so nothing is reflected into the URL.
  #loginWithError(code: string): RedirectTo {
    const query = new URLSearchParams({ error: code }).toString();
    return { url: `${this.#options.dashboardOrigin}/login?${query}` }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
  }
}
