import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { IClock } from "../../../application/ports/services/clock.port.ts";
import {
  COMPLETE_SIGN_UP,
  type ICompleteSignUp,
} from "../../../application/ports/use-cases/complete-sign-up.use-case.port.ts";
import {
  REFRESH_SESSION,
  type IRefreshSession,
} from "../../../application/ports/use-cases/refresh-session.use-case.port.ts";
import {
  SIGN_IN_WITH_PASSWORD,
  type ISignInWithPassword,
} from "../../../application/ports/use-cases/sign-in-with-password.use-case.port.ts";
import {
  SIGN_OUT,
  type ISignOut,
} from "../../../application/ports/use-cases/sign-out.use-case.port.ts";
import {
  START_SIGN_UP,
  type IStartSignUp,
} from "../../../application/ports/use-cases/start-sign-up.use-case.port.ts";
import {
  clearRefreshCookie,
  type ICookieReply,
  type ICookieRequest,
  readRefreshCookie,
  setRefreshCookie,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import { AuthEndpoints } from "../endpoints/auth.endpoints.ts";
import { toSessionResponse } from "../presenters/session.presenter.ts";
import { CompleteSignUpRequest } from "../schemas/complete-sign-up.request.ts";
import type { ISessionResponse } from "../../../../../shared/interface/http/responses/session.response.ts";
import { SignInRequest } from "../schemas/sign-in.request.ts";
import { StartSignUpRequest } from "../schemas/start-sign-up.request.ts";
import { IdentityErrors } from "../../../domain/errors/identity.errors.ts";

export const AUTH_HTTP_OPTIONS = Symbol("AuthHttpOptions");

export interface IAuthHttpOptions {
  dashboardOrigin: string;
  clock: IClock;
}

interface IAuthRequest extends ICookieRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

const DEAD_COOKIE_CODES: ReadonlySet<string> = new Set([
  ErrorCodes.UNAUTHENTICATED,
  ErrorCodes.REFRESH_REUSED,
]);

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  readonly #startSignUp: IStartSignUp;
  readonly #completeSignUp: ICompleteSignUp;
  readonly #signIn: ISignInWithPassword;
  readonly #refreshSession: IRefreshSession;
  readonly #signOut: ISignOut;
  readonly #options: IAuthHttpOptions;

  constructor(
    @Inject(START_SIGN_UP) startSignUp: IStartSignUp,
    @Inject(COMPLETE_SIGN_UP) completeSignUp: ICompleteSignUp,
    @Inject(SIGN_IN_WITH_PASSWORD) signIn: ISignInWithPassword,
    @Inject(REFRESH_SESSION) refreshSession: IRefreshSession,
    @Inject(SIGN_OUT) signOut: ISignOut,
    @Inject(AUTH_HTTP_OPTIONS) options: IAuthHttpOptions,
  ) {
    this.#startSignUp = startSignUp;
    this.#completeSignUp = completeSignUp;
    this.#signIn = signIn;
    this.#refreshSession = refreshSession;
    this.#signOut = signOut;
    this.#options = options;
  }

  @Post("signup/start")
  @Endpoint(AuthEndpoints.startSignUp)
  async startSignUp(
    @ValidBody(StartSignUpRequest) body: StartSignUpRequest,
    @Req() request: IAuthRequest,
  ): Promise<void> {
    await this.#startSignUp.execute({ email: body.email, ip: clientOf(request).ip });
  }

  @Post("signup/complete")
  @Endpoint(AuthEndpoints.completeSignUp)
  async completeSignUp(
    @ValidBody(CompleteSignUpRequest) body: CompleteSignUpRequest,
    @Req() request: IAuthRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<ISessionResponse> {
    const { user, session } = await this.#completeSignUp.execute({
      token: body.token,
      password: body.password,
      displayName: body.displayName,
      ...clientOf(request),
    });
    setRefreshCookie(reply, session.refreshToken.value);
    return toSessionResponse(user, session, this.#options.clock.now());
  }

  @Post("login")
  @Endpoint(AuthEndpoints.login)
  async login(
    @ValidBody(SignInRequest) body: SignInRequest,
    @Req() request: IAuthRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<ISessionResponse> {
    const { user, session } = await this.#signIn.execute({
      email: body.email,
      password: body.password,
      ...clientOf(request),
    });
    setRefreshCookie(reply, session.refreshToken.value);
    return toSessionResponse(user, session, this.#options.clock.now());
  }

  @Post("refresh")
  @Endpoint(AuthEndpoints.refresh)
  async refresh(
    @Req() request: IAuthRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<ISessionResponse> {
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
  @Endpoint(AuthEndpoints.logout)
  async logout(
    @Req() request: IAuthRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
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
  #requireDashboardOrigin(request: IAuthRequest): void {
    if (request.headers["origin"] !== this.#options.dashboardOrigin) {
      throw IdentityErrors.requestNotFromDashboard();
    }
  }
}

function clientOf(request: IAuthRequest): { ip: string | null; userAgent: string | null } {
  const userAgent = request.headers["user-agent"];
  return {
    ip: request.ip === "" ? null : request.ip,
    userAgent: typeof userAgent === "string" && userAgent !== "" ? userAgent : null,
  };
}
