import { Controller, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  ACCEPT_INVITE,
  type IAcceptInvite,
} from "../../../application/ports/use-cases/invites/accept-invite.use-case.port.ts";
import { InviteAcceptanceEndpoints } from "../endpoints/invite-acceptance.endpoints.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { AcceptInviteRequest } from "../schemas/accept-invite.request.ts";
import type { IAcceptInviteResponse } from "../schemas/accept-invite.response.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("invites")
export class InviteAcceptanceController {
  readonly #acceptInvite: IAcceptInvite;

  constructor(@Inject(ACCEPT_INVITE) acceptInvite: IAcceptInvite) {
    this.#acceptInvite = acceptInvite;
  }

  @Post("accept")
  @Endpoint(InviteAcceptanceEndpoints.accept)
  async accept(
    @ValidBody(AcceptInviteRequest) body: AcceptInviteRequest,
    @CurrentUserId() userId: UserId,
    @Req() request: IClientRequest,
  ): Promise<IAcceptInviteResponse> {
    const result = await this.#acceptInvite.execute({
      userId,
      token: body.token,
      ip: request.ip === "" ? null : request.ip,
    });
    return toAcceptInviteResponse(result);
  }
}
