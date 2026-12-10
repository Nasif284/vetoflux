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
import { Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Clock } from "../../../application/ports/services/clock.port.ts";
import { CompleteSignUp } from "../../../application/use-cases/complete-sign-up.use-case.ts";
import { RefreshSession } from "../../../application/use-cases/refresh-session.use-case.ts";
import { SignInWithPassword } from "../../../application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "../../../application/use-cases/sign-out.use-case.ts";
import { StartSignUp } from "../../../application/use-cases/start-sign-up.use-case.ts";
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

export const AUTH_HTTP_OPTIONS = Symbol("AuthHttpOptions");

export interface AuthHttpOptions {
  // `DASHBOARD_ORIGIN`; refresh and logout accept only requests from exactly this origin.
  dashboardOrigin: string;
  // For `expires_in`, measured against the same clock that set the token's expiry.
  clock: Clock;
}

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface AuthRequest extends CookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

// Refusals that mean the cookie can never work again, so the browser should drop it. A server
// error is not one of them: the token may still be good, and clearing it would sign the user out.
const DEAD_COOKIE_CODES: ReadonlySet<string> = new Set(["VF_UNAUTHENTICATED", "VF_REFRESH_REUSED"]);

// Every route runs before the caller has an access token, but @Public() is set route by route,
// so a route added here later is authenticated unless it opts out.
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
    @Inject(StartSignUp) startSignUp: StartSignUp,
    @Inject(CompleteSignUp) completeSignUp: CompleteSignUp,
    @Inject(SignInWithPassword) signIn: SignInWithPassword,
    @Inject(RefreshSession) refreshSession: RefreshSession,
    @Inject(SignOut) signOut: SignOut,
    @Inject(AUTH_HTTP_OPTIONS) options: AuthHttpOptions,
  ) {
    this.#startSignUp = startSignUp;
    this.#completeSignUp = completeSignUp;
    this.#signIn = signIn;
    this.#refreshSession = refreshSession;
    this.#signOut = signOut;
    this.#options = options;
  }

  // Security: 202 with no body in every case, so the answer never shows whether the email has
  // an account.
  @Public()
  @Post("signup/start")
  @HttpCode(202)
  @ApiBody({ type: StartSignUpRequest })
  @ApiAcceptedResponse({ description: "Same answer whether or not the email has an account." })
  @ApiErrors("VF_VALIDATION_FAILED", "VF_PAYLOAD_TOO_LARGE", "VF_RATE_LIMITED")
  async startSignUp(
    @ValidBody(StartSignUpRequest) body: StartSignUpRequest,
    @Req() request: AuthRequest,
  ): Promise<void> {
    await this.#startSignUp.execute({ email: body.email, ip: clientOf(request).ip });
  }

  @Public()
  @Post("signup/complete")
  @HttpCode(201)
  @ApiBody({ type: CompleteSignUpRequest })
  @ApiCreatedResponse({ type: SessionResponseDoc, description: "Also sets the refresh cookie." })
  @ApiErrors("VF_VALIDATION_FAILED", "VF_TOKEN_INVALID", "VF_PAYLOAD_TOO_LARGE", "VF_CONFLICT")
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
  @HttpCode(200)
  @ApiBody({ type: SignInRequest })
  @ApiOkResponse({ type: SessionResponseDoc, description: "Also sets the refresh cookie." })
  @ApiErrors(
    "VF_VALIDATION_FAILED",
    "VF_PAYLOAD_TOO_LARGE",
    "VF_INVALID_CREDENTIALS",
    "VF_ACCOUNT_LOCKED",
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
  @HttpCode(200)
  @ApiCookieAuth()
  @ApiOkResponse({ type: SessionResponseDoc, description: "Also rotates the refresh cookie." })
  @ApiErrors("VF_UNAUTHENTICATED", "VF_REFRESH_REUSED", "VF_FORBIDDEN")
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
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiNoContentResponse({ description: "Also clears the refresh cookie." })
  @ApiErrors("VF_UNAUTHENTICATED", "VF_FORBIDDEN")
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

  // Security: CSRF defence for routes that act on the cookie alone; a missing Origin is refused
  // too, and nothing is rotated or cleared. See docs/specs/s4-sign-in.md §12 Q6.
  #requireDashboardOrigin(request: AuthRequest): void {
    if (request.headers["origin"] !== this.#options.dashboardOrigin) {
      throw new DomainError("VF_FORBIDDEN", "This request must come from the dashboard.");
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
