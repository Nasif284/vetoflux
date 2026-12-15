import { Controller, Delete, Get, Headers, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CANCEL_INVITE,
  type CancelInvite,
} from "../../../application/ports/use-cases/invites/cancel-invite.use-case.port.ts";
import {
  CREATE_INVITE,
  type CreateInvite,
} from "../../../application/ports/use-cases/invites/create-invite.use-case.port.ts";
import {
  LIST_INVITES,
  type ListInvites,
} from "../../../application/ports/use-cases/invites/list-invites.use-case.port.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../decorators/workspace-context.decorator.ts";
import { InvitesEndpoints } from "../endpoints/invites.endpoints.ts";
import { readIdempotencyKey, requestHashOf } from "../idempotency/idempotency-key.ts";
import { parseInviteId } from "../ids/invite-id.ts";
import { decodeCursor } from "../pagination/cursor.ts";
import { toCreatedInviteResponse, toInvitePageResponse } from "../presenters/invite.presenter.ts";
import { CreateInviteRequest } from "../schemas/create-invite.request.ts";
import type { InvitePageResponse } from "../schemas/invite-page.response.ts";
import type { InviteResponse } from "../schemas/invite.response.ts";
import { ListInvitesRequest } from "../schemas/list-invites.request.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

@ApiTags("invites")
@Controller("workspaces/:ws/invites")
export class InvitesController {
  readonly #listInvites: ListInvites;
  readonly #createInvite: CreateInvite;
  readonly #cancelInvite: CancelInvite;

  constructor(
    @Inject(LIST_INVITES) listInvites: ListInvites,
    @Inject(CREATE_INVITE) createInvite: CreateInvite,
    @Inject(CANCEL_INVITE) cancelInvite: CancelInvite,
  ) {
    this.#listInvites = listInvites;
    this.#createInvite = createInvite;
    this.#cancelInvite = cancelInvite;
  }

  @Get()
  @Endpoint(InvitesEndpoints.list)
  async list(
    @ValidQuery(ListInvitesRequest) query: ListInvitesRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<InvitePageResponse> {
    const result = await this.#listInvites.execute({
      ...context,
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toInvitePageResponse(result);
  }

  // Security: the answer never carries the token or the link.
  @Post()
  @Endpoint(InvitesEndpoints.create)
  async create(
    @ValidBody(CreateInviteRequest) body: CreateInviteRequest,
    @Headers("idempotency-key") rawIdempotencyKey: unknown,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<InviteResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createInvite.execute({
      ...context,
      email: body.email,
      role: body.role,
      ip: request.ip === "" ? null : request.ip,
      // The hash is of the validated body, so a replay is matched on what the API accepted.
      idempotency: key === undefined ? undefined : { key, requestHash: requestHashOf(body) },
    });
    return toCreatedInviteResponse(result);
  }

  @Delete(":invite_id")
  @Endpoint(InvitesEndpoints.cancel)
  async cancel(
    @Param("invite_id") rawInviteId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#cancelInvite.execute({
      ...context,
      inviteId: parseInviteId(rawInviteId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}
