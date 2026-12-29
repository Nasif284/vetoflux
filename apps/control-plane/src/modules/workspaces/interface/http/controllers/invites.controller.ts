import { Controller, Delete, Get, Headers, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CANCEL_INVITE,
  type ICancelInvite,
} from "../../../application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import {
  CREATE_INVITE,
  type ICreateInvite,
} from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import {
  LIST_INVITES,
  type IListInvites,
} from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import { InvitesEndpoints } from "../endpoints/invites.endpoints.ts";
import { readIdempotencyKey, requestHashOf } from "../idempotency/idempotency-key.ts";
import { parseInviteId } from "../ids/invite-id.ts";
import { toCreatedInviteResponse, toInvitePage } from "../presenters/invite.presenter.ts";
import { CreateInviteRequest } from "../schemas/create-invite.request.ts";
import type { IInviteResponse } from "../schemas/invite.response.ts";
import { ListInvitesRequest } from "../schemas/list-invites.request.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("workspaces/:ws/invites")
export class InvitesController {
  readonly #listInvites: IListInvites;
  readonly #createInvite: ICreateInvite;
  readonly #cancelInvite: ICancelInvite;

  constructor(
    @Inject(LIST_INVITES) listInvites: IListInvites,
    @Inject(CREATE_INVITE) createInvite: ICreateInvite,
    @Inject(CANCEL_INVITE) cancelInvite: ICancelInvite,
  ) {
    this.#listInvites = listInvites;
    this.#createInvite = createInvite;
    this.#cancelInvite = cancelInvite;
  }

  @Get()
  @Endpoint(InvitesEndpoints.list)
  async list(
    @ValidQuery(ListInvitesRequest) query: ListInvitesRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IInviteResponse>> {
    const result = await this.#listInvites.execute({
      ...context,
      ...paginationOf(query),
    });
    return toInvitePage(result);
  }

  @Post()
  @Endpoint(InvitesEndpoints.create)
  async create(
    @ValidBody(CreateInviteRequest) body: CreateInviteRequest,
    @Headers("idempotency-key") rawIdempotencyKey: unknown,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IInviteResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createInvite.execute({
      ...context,
      email: body.email,
      role: body.role,
      ip: request.ip === "" ? null : request.ip,
      idempotency: key === undefined ? undefined : { key, requestHash: requestHashOf(body) },
    });
    return toCreatedInviteResponse(result);
  }

  @Delete(":inviteId")
  @Endpoint(InvitesEndpoints.cancel)
  async cancel(
    @Param("inviteId") rawInviteId: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<void> {
    await this.#cancelInvite.execute({
      ...context,
      inviteId: parseInviteId(rawInviteId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}
