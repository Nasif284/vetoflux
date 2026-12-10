import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, HttpCode, Inject, Post, Req } from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { AcceptInvite } from "../../../application/use-cases/invites/accept-invite.use-case.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { AcceptInviteRequest } from "../schemas/accept-invite.request.ts";
import {
  type AcceptInviteResponse,
  AcceptInviteResponseDoc,
} from "../schemas/accept-invite.response.ts";

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// Security: not @Public(). The caller must be signed in, so the invite is checked against the
// account's email (spec Q5), and there is no `{ws}`: the token alone names the workspace.
@ApiTags("invites")
@ApiBearerAuth()
@Controller("invites")
export class InviteAcceptanceController {
  readonly #acceptInvite: AcceptInvite;

  constructor(@Inject(AcceptInvite) acceptInvite: AcceptInvite) {
    this.#acceptInvite = acceptInvite;
  }

  // The token travels only in this body, never in a URL, so it stays out of request logs.
  @Post("accept")
  @HttpCode(200)
  @ApiBody({ type: AcceptInviteRequest })
  @ApiOkResponse({ type: AcceptInviteResponseDoc })
  @ApiErrors(
    "VF_UNAUTHENTICATED",
    "VF_TOKEN_EXPIRED",
    "VF_VALIDATION_FAILED",
    "VF_PAYLOAD_TOO_LARGE",
    "VF_TOKEN_INVALID",
    "VF_INVITE_EXPIRED",
    "VF_FORBIDDEN",
  )
  async accept(
    @ValidBody(AcceptInviteRequest) body: AcceptInviteRequest,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<AcceptInviteResponse> {
    const result = await this.#acceptInvite.execute({
      userId: UserId.create(principal.userId),
      token: body.token,
      ip: request.ip === "" ? null : request.ip,
    });
    return toAcceptInviteResponse(result);
  }
}
