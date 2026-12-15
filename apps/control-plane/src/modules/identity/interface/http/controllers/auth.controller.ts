import {
  ApiAcceptedResponse,
  ApiBody,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, HttpCode, HttpStatus, Inject, Post, Req, Res } from "@nestjs/common";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Clock } from "../../../application/ports/services/clock.port.ts";
import {
  COMPLETE_SIGN_UP,
  type CompleteSignUp,
} from "../../../application/ports/use-cases/complete-sign-up.use-case.port.ts";
import {
  REFRESH_SESSION,
  type RefreshSession,
} from "../../../application/ports/use-cases/refresh-session.use-case.port.ts";
import {
  SIGN_IN_WITH_PASSWORD,
  type SignInWithPassword,
} from "../../../application/ports/use-cases/sign-in-with-password.use-case.port.ts";
import {
  SIGN_OUT,
  type SignOut,
} from "../../../application/ports/use-cases/sign-out.use-case.port.ts";
import {
  START_SIGN_UP,
  type StartSignUp,
} from "../../../application/ports/use-cases/start-sign-up.use-case.port.ts";
import {
  clearRefreshCookie,
  type CookieReply,
  type CookieRequest,
  readRefreshCookie,
  setRefreshCookie,
} from "../cookies/refresh-token.cookie.ts";
import { toSessionResponse } from "../presenters/session.presenter.ts";
import { CompleteSignUpRequest } from "../schemas/complete-sign-up.request.ts";
import { type SessionResponse, SessionResponseDoc } from "../schemas/session.response.ts";
import { SignInRequest } from "../schemas/sign-in.request.ts";
import { StartSignUpRequest } from "../schemas/start-sign-up.request.ts";
import { IdentityErrors } from "../../../domain/errors/identity.errors.ts";

export const AUTH_HTTP_OPTIONS = Symbol("AuthHttpOptions");

export interface AuthHttpOptions {
  // `DASHBOARD_ORIGIN`; refresh and logout accept only requests from exactly this origin.
  dashboardOrigin: string;
  // For `expires_in`, measured against the same clock that set the token's expiry.
  clock: Clock;
}

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface AuthRequest extends CookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

// Refusals that mean the cookie can never work, so it is cleared; a 500 keeps it.
const DEAD_COOKIE_CODES: ReadonlySet<string> = new Set([
  ErrorCodes.UNAUTHENTICATED,
  ErrorCodes.REFRESH_REUSED,
]);

// Every route is pre-token, but @Public() is set per route so a new one stays authenticated.
@ApiTags("auth")
@Controller("auth")
export class AuthController {
  readonly #startSignUp: StartSignUp;
  readonly #completeSignUp: CompleteSignUp;
  readonly #signIn: SignInWithPassword;
  readonly #refreshSession: RefreshSession;
  readonly #signOut: SignOut;
  readonly #options: AuthHttpOptions;

  constructor(
    @Inject(START_SIGN_UP) startSignUp: StartSignUp,
    @Inject(COMPLETE_SIGN_UP) completeSignUp: CompleteSignUp,
    @Inject(SIGN_IN_WITH_PASSWORD) signIn: SignInWithPassword,
    @Inject(REFRESH_SESSION) refreshSession: RefreshSession,
    @Inject(SIGN_OUT) signOut: SignOut,
    @Inject(AUTH_HTTP_OPTIONS) options: AuthHttpOptions,
  ) {
    this.#startSignUp = startSignUp;
    this.#completeSignUp = completeSignUp;
    this.#signIn = signIn;
    this.#refreshSession = refreshSession;
    this.#signOut = signOut;
    this.#options = options;
  }

  // Security: 202 with no body every time, so the answer never shows whether an account exists.
  @Public()
  @Post("signup/start")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBody({ type: StartSignUpRequest })
  @ApiAcceptedResponse({ description: "Same answer whether or not the email has an account." })
  @ApiErrors(ErrorCodes.VALIDATION_FAILED, ErrorCodes.PAYLOAD_TOO_LARGE, ErrorCodes.RATE_LIMITED)
  async startSignUp(
    @ValidBody(StartSignUpRequest) body: StartSignUpRequest,
    @Req() request: AuthRequest,
  ): Promise<void> {
    await this.#startSignUp.execute({ email: body.email, ip: clientOf(request).ip });
  }

  @Public()
  @Post("signup/complete")
  @HttpCode(HttpStatus.CREATED)
  @ApiBody({ type: CompleteSignUpRequest })
  @ApiCreatedResponse({ type: SessionResponseDoc, description: "Also sets the refresh cookie." })
  @ApiErrors(
    ErrorCodes.VALIDATION_FAILED,
    ErrorCodes.TOKEN_INVALID,
    ErrorCodes.PAYLOAD_TOO_LARGE,
    ErrorCodes.CONFLICT,
  )
  async completeSignUp(
    @ValidBody(CompleteSignUpRequest) body: CompleteSignUpRequest,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<SessionResponse> {
    const { user, session } = await this.#completeSignUp.execute({
      token: body.token,
      password: body.password,
      displayName: body.display_name,
      ...clientOf(request),
    });
    setRefreshCookie(reply, session.refreshToken.value);
    return toSessionResponse(user, session, this.#options.clock.now());
  }

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: SignInRequest })
  @ApiOkResponse({ type: SessionResponseDoc, description: "Also sets the refresh cookie." })
  @ApiErrors(
    ErrorCodes.VALIDATION_FAILED,
    ErrorCodes.PAYLOAD_TOO_LARGE,
    ErrorCodes.INVALID_CREDENTIALS,
    ErrorCodes.ACCOUNT_LOCKED,
  )
  async login(
    @ValidBody(SignInRequest) body: SignInRequest,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<SessionResponse> {
    const { user, session } = await this.#signIn.execute({
      email: body.email,
      password: body.password,
      ...clientOf(request),
    });
    setRefreshCookie(reply, session.refreshToken.value);
    return toSessionResponse(user, session, this.#options.clock.now());
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth()
  @ApiOkResponse({ type: SessionResponseDoc, description: "Also rotates the refresh cookie." })
  @ApiErrors(ErrorCodes.UNAUTHENTICATED, ErrorCodes.REFRESH_REUSED, ErrorCodes.FORBIDDEN)
  async refresh(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<SessionResponse> {
    this.#requireDashboardOrigin(request);
    try {
      const { user, session } = await this.#refreshSession.execute({
        refreshToken: readRefreshCookie(request),
        ...clientOf(request),
      });
      setRefreshCookie(reply, session.refreshToken.value);
      return toSessionResponse(user, session, this.#options.clock.now());
    } catch (error) {
      if (error instanceof DomainError && DEAD_COOKIE_CODES.has(error.code)) {
        clearRefreshCookie(reply);
      }
      throw error;
    }
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiNoContentResponse({ description: "Also clears the refresh cookie." })
  @ApiErrors(ErrorCodes.UNAUTHENTICATED, ErrorCodes.FORBIDDEN)
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<void> {
    this.#requireDashboardOrigin(request);
    try {
      await this.#signOut.execute({ refreshToken: readRefreshCookie(request) });
    } catch (error) {
      if (error instanceof DomainError && DEAD_COOKIE_CODES.has(error.code)) {
        clearRefreshCookie(reply);
      }
      throw error;
    }
    clearRefreshCookie(reply);
  }

  // Security: CSRF check for cookie-only routes; a missing Origin is refused (spec §12 Q6).
  #requireDashboardOrigin(request: AuthRequest): void {
    if (request.headers["origin"] !== this.#options.dashboardOrigin) {
      throw IdentityErrors.requestNotFromDashboard();
    }
  }
}

function clientOf(request: AuthRequest): { ip: string | null; userAgent: string | null } {
  const userAgent = request.headers["user-agent"];
  return {
    ip: request.ip === "" ? null : request.ip,
    userAgent: typeof userAgent === "string" && userAgent !== "" ? userAgent : null,
  };
}
