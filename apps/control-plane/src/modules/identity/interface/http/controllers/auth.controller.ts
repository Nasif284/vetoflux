import { Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { DomainError } from "@vetoflux/errors";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Clock } from "../../../application/ports/services/clock.port.ts";
import { RefreshSession } from "../../../application/use-cases/refresh-session.use-case.ts";
import { SignInWithPassword } from "../../../application/use-cases/sign-in-with-password.use-case.ts";
import { SignOut } from "../../../application/use-cases/sign-out.use-case.ts";
import { SignUpWithPassword } from "../../../application/use-cases/sign-up-with-password.use-case.ts";
import {
  clearRefreshCookie,
  type CookieReply,
  type CookieRequest,
  readRefreshCookie,
  setRefreshCookie,
} from "../cookies/refresh-token.cookie.ts";
import { toSessionResponse } from "../presenters/session.presenter.ts";
import type { SessionResponse } from "../schemas/session.response.ts";
import { SignInRequest } from "../schemas/sign-in.request.ts";
import { SignUpRequest } from "../schemas/sign-up.request.ts";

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

@Public()
@Controller("auth")
export class AuthController {
  readonly #signUp: SignUpWithPassword;
  readonly #signIn: SignInWithPassword;
  readonly #refreshSession: RefreshSession;
  readonly #signOut: SignOut;
  readonly #options: AuthHttpOptions;

  constructor(
    @Inject(SignUpWithPassword) signUp: SignUpWithPassword,
    @Inject(SignInWithPassword) signIn: SignInWithPassword,
    @Inject(RefreshSession) refreshSession: RefreshSession,
    @Inject(SignOut) signOut: SignOut,
    @Inject(AUTH_HTTP_OPTIONS) options: AuthHttpOptions,
  ) {
    this.#signUp = signUp;
    this.#signIn = signIn;
    this.#refreshSession = refreshSession;
    this.#signOut = signOut;
    this.#options = options;
  }

  @Post("signup")
  @HttpCode(201)
  async signUp(
    @ValidBody(SignUpRequest) body: SignUpRequest,
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<SessionResponse> {
    const { user, session } = await this.#signUp.execute({
      email: body.email,
      password: body.password,
      displayName: body.display_name,
      ...clientOf(request),
    });
    setRefreshCookie(reply, session.refreshToken.value);
    return toSessionResponse(user, session, this.#options.clock.now());
  }

  @Post("login")
  @HttpCode(200)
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

  @Post("refresh")
  @HttpCode(200)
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

  @Post("logout")
  @HttpCode(204)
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
