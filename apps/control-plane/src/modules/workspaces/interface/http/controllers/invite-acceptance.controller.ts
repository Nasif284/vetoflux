import { Controller, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  ACCEPT_INVITE,
  type AcceptInvite,
} from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { InviteAcceptanceEndpoints } from "../endpoints/invite-acceptance.endpoints.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { AcceptInviteRequest } from "../schemas/accept-invite.request.ts";
import type { AcceptInviteResponse } from "../schemas/accept-invite.response.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("invites")
export class InviteAcceptanceController {
  readonly #acceptInvite: AcceptInvite;

  constructor(@Inject(ACCEPT_INVITE) acceptInvite: AcceptInvite) {
    this.#acceptInvite = acceptInvite;
  }

  // The token travels only in this body, never in a URL, so it stays out of request logs.
  @Post("accept")
  @Endpoint(InviteAcceptanceEndpoints.accept)
  async accept(
    @ValidBody(AcceptInviteRequest) body: AcceptInviteRequest,
    @CurrentUserId() userId: UserId,
    @Req() request: ClientRequest,
  ): Promise<AcceptInviteResponse> {
    const result = await this.#acceptInvite.execute({
      userId,
      token: body.token,
      ip: request.ip === "" ? null : request.ip,
    });
    return toAcceptInviteResponse(result);
  }
}
