import { ErrorCodes } from "@vetoflux/errors";
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, HttpCode, HttpStatus, Inject, Post, Req } from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import {
  ACCEPT_INVITE,
  type AcceptInvite,
} from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { AcceptInviteRequest } from "../schemas/accept-invite.request.ts";
import {
  type AcceptInviteResponse,
  AcceptInviteResponseDoc,
} from "../schemas/accept-invite.response.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// Security: not @Public(): the invite is checked against the account's email (Q5); no `{ws}`.
@ApiTags("invites")
@ApiBearerAuth()
@Controller("invites")
export class InviteAcceptanceController {
  readonly #acceptInvite: AcceptInvite;

  constructor(@Inject(ACCEPT_INVITE) acceptInvite: AcceptInvite) {
    this.#acceptInvite = acceptInvite;
  }

  // The token travels only in this body, never in a URL, so it stays out of request logs.
  @Post("accept")
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: AcceptInviteRequest })
  @ApiOkResponse({ type: AcceptInviteResponseDoc })
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.VALIDATION_FAILED,
    ErrorCodes.PAYLOAD_TOO_LARGE,
    ErrorCodes.TOKEN_INVALID,
    ErrorCodes.INVITE_EXPIRED,
    ErrorCodes.FORBIDDEN,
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
