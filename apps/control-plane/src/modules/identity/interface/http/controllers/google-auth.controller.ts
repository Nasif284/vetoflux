import { ApiFoundResponse, ApiQuery, ApiTags } from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, Get, Inject, Redirect, Req, Res } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import { CompleteGoogleSignIn } from "../../../application/use-cases/complete-google-sign-in.use-case.ts";
import { StartGoogleSignIn } from "../../../application/use-cases/start-google-sign-in.use-case.ts";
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

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface CallbackRequest extends CookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

interface RedirectTo {
  url: string;
}

// Refusals the dashboard's login page explains. Anything else goes to the global error filter,
// so a bug is logged and answered with a 500 (spec §12 Q8).
const REDIRECTED_CODES: ReadonlySet<string> = new Set([
  "VF_OAUTH_STATE_INVALID",
  "VF_OAUTH_EMAIL_UNVERIFIED",
  "VF_DEPENDENCY_UNAVAILABLE",
  "VF_UNAUTHENTICATED",
]);

@ApiTags("auth")
@Public()
@Controller("auth/google")
export class GoogleAuthController {
  readonly #start: StartGoogleSignIn;
  readonly #complete: CompleteGoogleSignIn;
  readonly #options: GoogleHttpOptions;

  constructor(
    @Inject(StartGoogleSignIn) start: StartGoogleSignIn,
    @Inject(CompleteGoogleSignIn) complete: CompleteGoogleSignIn,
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
  @ApiErrors("VF_VALIDATION_FAILED")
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

    // Google sends `error` (for example access_denied) instead of a code when sign-in did not
    // finish; that is the same refusal as a bad code.
    if (query.error !== undefined || query.code === undefined || query.state === undefined) {
      return this.#loginWithError("VF_OAUTH_STATE_INVALID");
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
      // Security: no token in the URL. The dashboard calls /auth/refresh for an access token.
      // returnTo was checked by ReturnPath, so this stays on the dashboard's origin.
      return { url: `${this.#options.dashboardOrigin}${returnTo}` }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
    } catch (error) {
      if (error instanceof DomainError && REDIRECTED_CODES.has(error.code)) {
        return this.#loginWithError(error.code);
      }
      throw error;
    }
  }

  // Security: the code only, never the message or anything Google sent, so nothing from the
  // request is reflected into the dashboard's URL.
  #loginWithError(code: string): RedirectTo {
    const query = new URLSearchParams({ error: code }).toString();
    return { url: `${this.#options.dashboardOrigin}/login?${query}` }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
  }
}
