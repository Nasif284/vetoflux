import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import { DomainError, isDomainError } from "@vetoflux/errors";
import type { FastifyReply, FastifyRequest } from "fastify";
import { CurrentUser } from "../../../../auth/current-user.decorator.ts";
import { Public, SignedIn } from "../../../../auth/public.decorator.ts";
import type { SignedInUser } from "../../../../auth/request-auth.ts";
import type { RefreshSession } from "../../application/use-cases/refresh-session.ts";
import type { ResendVerificationEmail } from "../../application/use-cases/resend-verification-email.ts";
import type { SignInWithPassword } from "../../application/use-cases/sign-in-with-password.ts";
import type { SignOut } from "../../application/use-cases/sign-out.ts";
import type { SignUp } from "../../application/use-cases/sign-up.ts";
import type { ClientInfo } from "../../application/use-cases/start-session.ts";
import type { VerifyEmail } from "../../application/use-cases/verify-email.ts";
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from "./auth-cookies.ts";
import { HttpRefusal } from "../../../../shared/http/http-error.ts";
import { SignInBody, SignUpBody, VerifyEmailBody } from "./dto/auth.dto.ts";
import {
  REFRESH_SESSION,
  RESEND_VERIFICATION_EMAIL,
  SIGN_IN_WITH_PASSWORD,
  SIGN_OUT,
  SIGN_UP,
  VERIFY_EMAIL,
} from "./identity-http.tokens.ts";
import {
  presentAccessToken,
  presentUser,
  type AccessTokenJson,
  type UserJson,
} from "./identity.presenter.ts";
import { DashboardOriginGuard, JsonBodyGuard } from "./json-request.guard.ts";
import { ValidBody } from "./valid-body.ts";

type SessionJson = AccessTokenJson & { user: UserJson };

/**
 * Email and password sign-in routes (api.md "S4 Control Plane API · 1"). Each one parses the
 * request, calls one use case and maps the result; the rules live in the use cases.
 */
@Controller("auth")
export class AuthController {
  readonly #signUp: SignUp;
  readonly #signIn: SignInWithPassword;
  readonly #refresh: RefreshSession;
  readonly #signOut: SignOut;
  readonly #verifyEmail: VerifyEmail;
  readonly #resendVerificationEmail: ResendVerificationEmail;

  constructor(
    @Inject(SIGN_UP) signUp: SignUp,
    @Inject(SIGN_IN_WITH_PASSWORD) signIn: SignInWithPassword,
    @Inject(REFRESH_SESSION) refresh: RefreshSession,
    @Inject(SIGN_OUT) signOut: SignOut,
    @Inject(VERIFY_EMAIL) verifyEmail: VerifyEmail,
    @Inject(RESEND_VERIFICATION_EMAIL) resendVerificationEmail: ResendVerificationEmail,
  ) {
    this.#signUp = signUp;
    this.#signIn = signIn;
    this.#refresh = refresh;
    this.#signOut = signOut;
    this.#verifyEmail = verifyEmail;
    this.#resendVerificationEmail = resendVerificationEmail;
  }

  @Post("signup")
  @Public()
  @HttpCode(201)
  @UseGuards(DashboardOriginGuard)
  async signUp(
    @ValidBody(SignUpBody) body: SignUpBody,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionJson> {
    const { user, session } = await this.#signUp.execute({
      email: body.email,
      password: body.password,
      displayName: body.display_name,
      client: clientInfo(request),
    });
    setRefreshCookie(reply, session);
    return { user: presentUser(user), ...presentAccessToken(session) };
  }

  @Post("login")
  @Public()
  @HttpCode(200)
  @UseGuards(DashboardOriginGuard)
  async signIn(
    @ValidBody(SignInBody) body: SignInBody,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionJson> {
    const { user, session } = await this.#signIn.execute({
      email: body.email,
      password: body.password,
      client: clientInfo(request),
    });
    setRefreshCookie(reply, session);
    return { user: presentUser(user), ...presentAccessToken(session) };
  }

  @Post("refresh")
  @Public()
  @HttpCode(200)
  @UseGuards(DashboardOriginGuard)
  async refresh(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AccessTokenJson> {
    requireEmptyBody(body);
    const refreshToken = requireRefreshCookie(request);
    try {
      const session = await this.#refresh.execute({ refreshToken, client: clientInfo(request) });
      setRefreshCookie(reply, session);
      return presentAccessToken(session);
    } catch (error) {
      // A cookie the server refused (reused, revoked, expired, unknown) is dead: tell the
      // browser to drop it. After any other error (database down) it is still good, so it
      // stays: an outage must not sign everyone out.
      if (isSessionRefusal(error)) {
        clearRefreshCookie(reply);
      }
      throw error;
    }
  }

  @Post("logout")
  @Public()
  @HttpCode(204)
  @UseGuards(DashboardOriginGuard)
  async signOut(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    requireEmptyBody(body);
    const refreshToken = requireRefreshCookie(request);
    try {
      await this.#signOut.execute({ refreshToken });
    } catch (error) {
      // Unknown token: nothing to revoke, so drop the cookie. Any other error (database down)
      // means the session may still be live: keep the cookie so the user can sign out again.
      if (isSessionRefusal(error)) {
        clearRefreshCookie(reply);
      }
      throw error;
    }
    // Cleared only now, after the revoke is saved.
    clearRefreshCookie(reply);
  }

  @Post("email/verify")
  @Public()
  @HttpCode(200)
  @UseGuards(JsonBodyGuard)
  async verifyEmail(
    @ValidBody(VerifyEmailBody) body: VerifyEmailBody,
  ): Promise<{ email_verified_at: string }> {
    const { emailVerifiedAt } = await this.#verifyEmail.execute({ token: body.token });
    return { email_verified_at: emailVerifiedAt.toISOString() };
  }

  /**
   * Needs an access token (spec Q12), not the cookie, so no Origin check: a browser never adds
   * the Authorization header by itself, so another site cannot make this request as the user.
   */
  @Post("email/resend")
  @SignedIn()
  @HttpCode(202)
  @UseGuards(JsonBodyGuard)
  async resendVerificationEmail(
    @Body() body: unknown,
    @CurrentUser() user: SignedInUser,
  ): Promise<void> {
    requireEmptyBody(body);
    await this.#resendVerificationEmail.execute({ userId: user.userId });
  }
}

/**
 * Refresh, sign-out and resend take no input but the cookie or token. The client still sends `{}` as JSON: the
 * JSON content type forces a CORS preflight, part of the CSRF defence (spec Q8). Anything else
 * in the body is refused, like an unknown field on any other route.
 */
function requireEmptyBody(body: unknown): void {
  const isEmptyObject =
    typeof body === "object" &&
    body !== null &&
    !Array.isArray(body) &&
    Object.keys(body).length === 0;
  if (!isEmptyObject) {
    throw new HttpRefusal(400, "VF_VALIDATION_FAILED", "The request is not valid.");
  }
}

/** The server looked at the refresh token and refused it: the cookie is of no further use. */
function isSessionRefusal(error: unknown): boolean {
  return (
    isDomainError(error) &&
    (error.code === "VF_UNAUTHENTICATED" || error.code === "VF_REFRESH_REUSED")
  );
}

function requireRefreshCookie(request: FastifyRequest): string {
  const token = readRefreshCookie(request);
  if (token === undefined) {
    throw new DomainError("VF_UNAUTHENTICATED", "No session.");
  }
  return token;
}

/**
 * Where the request came from, stored with the refresh token. `request.ip` honours only the
 * proxy hops configured in `trustProxy` (spec Q22), so a client cannot fake it with
 * X-Forwarded-For. The use case cuts the User-Agent to the 500 characters the column allows.
 */
function clientInfo(request: FastifyRequest): ClientInfo {
  return { ip: request.ip, userAgent: request.headers["user-agent"] ?? null };
}
