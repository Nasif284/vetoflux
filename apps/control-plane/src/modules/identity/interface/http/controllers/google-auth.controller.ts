import { ApiTags } from "@nestjs/swagger";
import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  COMPLETE_GOOGLE_SIGN_IN,
  type ICompleteGoogleSignIn,
} from "../../../application/ports/use-cases/complete-google-sign-in.use-case.port.ts";
import {
  START_GOOGLE_SIGN_IN,
  type IStartGoogleSignIn,
} from "../../../application/ports/use-cases/start-google-sign-in.use-case.port.ts";
import {
  clearOAuthStateCookie,
  readOAuthStateCookie,
  setOAuthStateCookie,
} from "../cookies/oauth-state.cookie.ts";
import {
  type ICookieReply,
  type ICookieRequest,
  setRefreshCookie,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import { GoogleAuthEndpoints } from "../endpoints/google-auth.endpoints.ts";
import { GoogleCallbackRequest } from "../schemas/google-callback.request.ts";
import { StartGoogleSignInRequest } from "../schemas/start-google-sign-in.request.ts";

export const GOOGLE_HTTP_OPTIONS = Symbol("GoogleHttpOptions");

export interface IGoogleHttpOptions {
  dashboardOrigin: string;
}

interface ICallbackRequest extends ICookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

interface IRedirectTo {
  url: string;
}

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
  readonly #start: IStartGoogleSignIn;
  readonly #complete: ICompleteGoogleSignIn;
  readonly #options: IGoogleHttpOptions;

  constructor(
    @Inject(START_GOOGLE_SIGN_IN) start: IStartGoogleSignIn,
    @Inject(COMPLETE_GOOGLE_SIGN_IN) complete: ICompleteGoogleSignIn,
    @Inject(GOOGLE_HTTP_OPTIONS) options: IGoogleHttpOptions,
  ) {
    this.#start = start;
    this.#complete = complete;
    this.#options = options;
  }

  @Get("start")
  @Endpoint(GoogleAuthEndpoints.start)
  async start(
    @ValidQuery(StartGoogleSignInRequest) query: StartGoogleSignInRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<IRedirectTo> {
    const { authorizationUrl, sealedState } = await this.#start.execute({
      returnTo: query.returnTo ?? "/",
    });
    setOAuthStateCookie(reply, sealedState);
    // Security: Google's authorization endpoint, built from config, never from the request.
    return { url: authorizationUrl }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
  }

  @Get("callback")
  @Endpoint(GoogleAuthEndpoints.callback)
  async callback(
    @ValidQuery(GoogleCallbackRequest) query: GoogleCallbackRequest,
    @Req() request: ICallbackRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<IRedirectTo> {
    clearOAuthStateCookie(reply);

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
  #loginWithError(code: string): IRedirectTo {
    const query = new URLSearchParams({ error: code }).toString();
    return { url: `${this.#options.dashboardOrigin}/login?${query}` }; // nosemgrep: typescript.nestjs.security.audit.nestjs-open-redirect.nestjs-open-redirect
  }
}
