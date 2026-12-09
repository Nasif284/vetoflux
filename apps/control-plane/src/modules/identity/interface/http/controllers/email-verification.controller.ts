import { Controller, HttpCode, Inject, Post, Req } from "@nestjs/common";
import { AllowUnverified } from "../../../../../shared/interface/http/decorators/allow-unverified.decorator.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { Public } from "../../../../../shared/interface/http/decorators/public.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { ResendVerificationEmail } from "../../../application/use-cases/resend-verification-email.use-case.ts";
import { VerifyEmail } from "../../../application/use-cases/verify-email.use-case.ts";
import type { EmailVerifiedResponse } from "../schemas/email-verified.response.ts";
import { VerifyEmailRequest } from "../schemas/verify-email.request.ts";

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// Security: no class-level @Public. Each route opts out on its own, so a route added here later
// is authenticated and verified by default.
@Controller("auth/email")
export class EmailVerificationController {
  readonly #verifyEmail: VerifyEmail;
  readonly #resend: ResendVerificationEmail;

  constructor(
    @Inject(VerifyEmail) verifyEmail: VerifyEmail,
    @Inject(ResendVerificationEmail) resend: ResendVerificationEmail,
  ) {
    this.#verifyEmail = verifyEmail;
    this.#resend = resend;
  }

  // Public: the link may be opened on another device, where nobody is signed in. It never signs
  // anyone in (spec §3.10), so it sets no cookie and returns no token.
  @Public()
  @Post("verify")
  @HttpCode(200)
  async verify(
    @ValidBody(VerifyEmailRequest) body: VerifyEmailRequest,
  ): Promise<EmailVerifiedResponse> {
    const { emailVerifiedAt } = await this.#verifyEmail.execute({ token: body.token });
    return { email_verified_at: emailVerifiedAt.toISOString() };
  }

  // Signed in, so its refusals (409, 429) reveal nothing about other people's accounts (Q13).
  @AllowUnverified()
  @Post("resend")
  @HttpCode(202)
  async resend(
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#resend.execute({
      userId: principal.userId,
      ip: request.ip === "" ? null : request.ip,
    });
  }
}
