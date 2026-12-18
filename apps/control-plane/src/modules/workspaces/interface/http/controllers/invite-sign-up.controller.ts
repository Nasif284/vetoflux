import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import {
  type CookieReply,
  setRefreshCookie,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { SessionResponse } from "../../../../../shared/interface/http/responses/session.response.ts";
import type { Clock } from "../../../application/ports/services/clock.port.ts";
import {
  SIGN_UP_WITH_INVITE,
  type SignUpWithInvite,
} from "../../../application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { InviteSignUpEndpoints } from "../endpoints/invite-sign-up.endpoints.ts";
import { toInviteSignUpResponse } from "../presenters/invite-sign-up.presenter.ts";
import { InviteSignUpRequest } from "../schemas/invite-sign-up.request.ts";

export const INVITE_SIGN_UP_HTTP_OPTIONS = Symbol("InviteSignUpHttpOptions");

export interface InviteSignUpHttpOptions {
  clock: Clock;
}

interface ClientRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

@ApiTags("auth")
@Controller("auth")
export class InviteSignUpController {
  readonly #signUpWithInvite: SignUpWithInvite;
  readonly #options: InviteSignUpHttpOptions;

  constructor(
    @Inject(SIGN_UP_WITH_INVITE) signUpWithInvite: SignUpWithInvite,
    @Inject(INVITE_SIGN_UP_HTTP_OPTIONS) options: InviteSignUpHttpOptions,
  ) {
    this.#signUpWithInvite = signUpWithInvite;
    this.#options = options;
  }

  // Security: the shared cookie helper, so this route can never set weaker flags than sign-in.
  @Post("invite-signup")
  @Endpoint(InviteSignUpEndpoints.signUp)
  async signUp(
    @ValidBody(InviteSignUpRequest) body: InviteSignUpRequest,
    @Req() request: ClientRequest,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<SessionResponse> {
    const userAgent = request.headers["user-agent"];
    const result = await this.#signUpWithInvite.execute({
      token: body.token,
      password: body.password,
      displayName: body.displayName,
      ip: request.ip === "" ? null : request.ip,
      userAgent: typeof userAgent === "string" && userAgent !== "" ? userAgent : null,
    });
    setRefreshCookie(reply, result.session.refreshToken.value);
    return toInviteSignUpResponse(result, this.#options.clock.now());
  }
}
