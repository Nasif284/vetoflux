import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  clearRefreshCookie,
  type ICookieReply,
} from "../../../../../shared/interface/http/cookies/refresh-token.cookie.ts";
import {
  REQUEST_PASSWORD_RESET,
  type IRequestPasswordReset,
} from "../../../application/ports/use-cases/request-password-reset.use-case.port.ts";
import {
  RESET_PASSWORD,
  type IResetPassword,
} from "../../../application/ports/use-cases/reset-password.use-case.port.ts";
import { PasswordEndpoints } from "../endpoints/password.endpoints.ts";
import { ForgotPasswordRequest } from "../schemas/forgot-password.request.ts";
import { ResetPasswordRequest } from "../schemas/reset-password.request.ts";

interface IPasswordRequest {
  ip: string;
}

@ApiTags("auth")
@Controller("auth/password")
export class PasswordController {
  readonly #requestReset: IRequestPasswordReset;
  readonly #resetPassword: IResetPassword;

  constructor(
    @Inject(REQUEST_PASSWORD_RESET) requestReset: IRequestPasswordReset,
    @Inject(RESET_PASSWORD) resetPassword: IResetPassword,
  ) {
    this.#requestReset = requestReset;
    this.#resetPassword = resetPassword;
  }

  @Post("forgot")
  @Endpoint(PasswordEndpoints.forgot)
  async forgot(
    @ValidBody(ForgotPasswordRequest) body: ForgotPasswordRequest,
    @Req() request: IPasswordRequest,
  ): Promise<null> {
    await this.#requestReset.execute({ email: body.email, ip: ipOf(request) });
    return null;
  }

  @Post("reset")
  @Endpoint(PasswordEndpoints.reset)
  async reset(
    @ValidBody(ResetPasswordRequest) body: ResetPasswordRequest,
    @Req() request: IPasswordRequest,
    @Res({ passthrough: true }) reply: ICookieReply,
  ): Promise<null> {
    await this.#resetPassword.execute({
      token: body.token,
      password: body.password,
      ip: ipOf(request),
    });
    // Security: every session just ended, so this browser's refresh cookie goes too.
    clearRefreshCookie(reply);
    return null;
  }
}

function ipOf(request: IPasswordRequest): string | null {
  return request.ip === "" ? null : request.ip;
}
