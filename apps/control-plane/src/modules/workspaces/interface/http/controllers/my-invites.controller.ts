import { Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import {
  ACCEPT_MY_INVITE,
  type IAcceptMyInvite,
} from "../../../application/ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";
import {
  LIST_MY_INVITES,
  type IListMyInvites,
} from "../../../application/ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { MyInvitesEndpoints } from "../endpoints/my-invites.endpoints.ts";
import { parseInviteId } from "../ids/invite-id.ts";
import { toAcceptInviteResponse } from "../presenters/invite.presenter.ts";
import { toMyInvitePage } from "../presenters/my-invite.presenter.ts";
import type { IAcceptInviteResponse } from "../schemas/accept-invite.response.ts";
import type { IMyInviteResponse } from "../schemas/my-invite.response.ts";
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("me/invites")
export class MyInvitesController {
  readonly #listMyInvites: IListMyInvites;
  readonly #acceptMyInvite: IAcceptMyInvite;

  constructor(
    @Inject(LIST_MY_INVITES) listMyInvites: IListMyInvites,
    @Inject(ACCEPT_MY_INVITE) acceptMyInvite: IAcceptMyInvite,
  ) {
    this.#listMyInvites = listMyInvites;
    this.#acceptMyInvite = acceptMyInvite;
  }

  @Get()
  @Endpoint(MyInvitesEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentUserId() userId: UserId,
  ): Promise<IPage<IMyInviteResponse>> {
    const result = await this.#listMyInvites.execute({ userId, ...paginationOf(query) });
    return toMyInvitePage(result);
  }

  @Post(":inviteId/accept")
  @Endpoint(MyInvitesEndpoints.accept)
  async accept(
    @Param("inviteId") rawInviteId: string,
    @CurrentUserId() userId: UserId,
    @Req() request: IClientRequest,
  ): Promise<IAcceptInviteResponse> {
    const result = await this.#acceptMyInvite.execute({
      userId,
      inviteId: parseInviteId(rawInviteId),
      ip: request.ip === "" ? null : request.ip,
    });
    return toAcceptInviteResponse(result);
  }
}
