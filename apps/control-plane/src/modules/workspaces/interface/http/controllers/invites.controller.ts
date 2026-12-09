import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { CurrentWorkspace } from "../../../../../shared/interface/http/decorators/current-workspace.decorator.ts";
import { RequireWorkspaceAction } from "../../../../../shared/interface/http/decorators/require-workspace-action.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { CancelInvite } from "../../../application/use-cases/invites/cancel-invite.use-case.ts";
import { CreateInvite } from "../../../application/use-cases/invites/create-invite.use-case.ts";
import { ListInvites } from "../../../application/use-cases/invites/list-invites.use-case.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { readIdempotencyKey, requestHashOf } from "../idempotency/idempotency-key.ts";
import { parseInviteId } from "../ids/invite-id.ts";
import { decodeCursor } from "../pagination/cursor.ts";
import { toCreatedInviteResponse, toInvitePageResponse } from "../presenters/invite.presenter.ts";
import { CreateInviteRequest } from "../schemas/create-invite.request.ts";
import type { InvitePageResponse } from "../schemas/invite-page.response.ts";
import type { InviteResponse } from "../schemas/invite.response.ts";
import { ListInvitesRequest } from "../schemas/list-invites.request.ts";

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// No route here is @Public(). Only owners and admins may see or send invites, so every route
// needs `manage_members`, listing included.
@Controller("workspaces/:ws/invites")
@RequireWorkspaceAction("manage_members")
export class InvitesController {
  readonly #listInvites: ListInvites;
  readonly #createInvite: CreateInvite;
  readonly #cancelInvite: CancelInvite;

  constructor(
    @Inject(ListInvites) listInvites: ListInvites,
    @Inject(CreateInvite) createInvite: CreateInvite,
    @Inject(CancelInvite) cancelInvite: CancelInvite,
  ) {
    this.#listInvites = listInvites;
    this.#createInvite = createInvite;
    this.#cancelInvite = cancelInvite;
  }

  @Get()
  async list(
    @ValidQuery(ListInvitesRequest) query: ListInvitesRequest,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<InvitePageResponse> {
    const result = await this.#listInvites.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toInvitePageResponse(result);
  }

  // Security: the answer never carries the token or the link; they reach only the invited
  // mailbox, through the email outbox.
  @Post()
  @HttpCode(201)
  async create(
    @ValidBody(CreateInviteRequest) body: CreateInviteRequest,
    @Headers("idempotency-key") rawIdempotencyKey: unknown,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<InviteResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createInvite.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      email: body.email,
      role: body.role,
      ip: request.ip === "" ? null : request.ip,
      // The hash is of the validated body, so a replay is matched on what the API accepted.
      idempotency: key === undefined ? undefined : { key, requestHash: requestHashOf(body) },
    });
    return toCreatedInviteResponse(result);
  }

  @Delete(":invite_id")
  @HttpCode(204)
  async cancel(
    @Param("invite_id") rawInviteId: string,
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<void> {
    await this.#cancelInvite.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
      inviteId: parseInviteId(rawInviteId),
      ip: request.ip === "" ? null : request.ip,
    });
  }
}
