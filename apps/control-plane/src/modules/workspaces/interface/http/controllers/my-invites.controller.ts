import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import {
  ACCEPT_MY_INVITE,
  type AcceptMyInvite,
} from "../../../application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import {
  LIST_MY_INVITES,
  type ListMyInvites,
} from "../../../application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { MyInvitesEndpoints } from "../endpoints/my-invites.endpoints.ts";
import { parseInviteId } from "../ids/invite-id.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { toMyInvitePage } from "../presenters/my-invite.presenter.ts";
import type { AcceptInviteResponse } from "../schemas/accept-invite.response.ts";
import type { MyInviteResponse } from "../schemas/my-invite.response.ts";
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("me/invites")
export class MyInvitesController {
  readonly #listMyInvites: ListMyInvites;
  readonly #acceptMyInvite: AcceptMyInvite;

  constructor(
    @Inject(LIST_MY_INVITES) listMyInvites: ListMyInvites,
    @Inject(ACCEPT_MY_INVITE) acceptMyInvite: AcceptMyInvite,
  ) {
    this.#listMyInvites = listMyInvites;
    this.#acceptMyInvite = acceptMyInvite;
  }

  @Get()
  @Endpoint(MyInvitesEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentUserId() userId: UserId,
  ): Promise<Page<MyInviteResponse>> {
    const result = await this.#listMyInvites.execute({ userId, ...paginationOf(query) });
    return toMyInvitePage(result);
  }

  @Post(":inviteId/accept")
  @Endpoint(MyInvitesEndpoints.accept)
  async accept(
    @Param("inviteId") rawInviteId: string,
    @CurrentUserId() userId: UserId,
    @Req() request: ClientRequest,
  ): Promise<AcceptInviteResponse> {
    const result = await this.#acceptMyInvite.execute({
      userId,
      inviteId: parseInviteId(rawInviteId),
      ip: request.ip === "" ? null : request.ip,
    });
    return toAcceptInviteResponse(result);
  }
}
