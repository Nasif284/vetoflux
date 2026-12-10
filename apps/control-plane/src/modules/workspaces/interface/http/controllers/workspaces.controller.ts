import { Controller, Get, Headers, HttpCode, Inject, Post, Req } from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { CurrentWorkspace } from "../../../../../shared/interface/http/decorators/current-workspace.decorator.ts";
import { RequireWorkspaceAction } from "../../../../../shared/interface/http/decorators/require-workspace-action.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
import { CreateWorkspace } from "../../../application/use-cases/workspaces/create-workspace.use-case.ts";
import { GetWorkspace } from "../../../application/use-cases/workspaces/get-workspace.use-case.ts";
import { ListMyWorkspaces } from "../../../application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { readIdempotencyKey, requestHashOf } from "../idempotency/idempotency-key.ts";
import { decodeCursor } from "../pagination/cursor.ts";
import {
  toCreatedWorkspaceResponse,
  toWorkspacePageResponse,
  toWorkspaceResponse,
} from "../presenters/workspace.presenter.ts";
import { CreateWorkspaceRequest } from "../schemas/create-workspace.request.ts";
import { PageRequest } from "../schemas/page.request.ts";
import type { WorkspacePageResponse } from "../schemas/workspace-page.response.ts";
import type { WorkspaceResponse } from "../schemas/workspace.response.ts";

// Structural type, so the controller does not depend on Fastify directly. `ip` already honours
// TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// No route here is @Public(): every one needs a signed-in user.
@Controller("workspaces")
export class WorkspacesController {
  readonly #createWorkspace: CreateWorkspace;
  readonly #listMyWorkspaces: ListMyWorkspaces;
  readonly #getWorkspace: GetWorkspace;

  constructor(
    @Inject(CreateWorkspace) createWorkspace: CreateWorkspace,
    @Inject(ListMyWorkspaces) listMyWorkspaces: ListMyWorkspaces,
    @Inject(GetWorkspace) getWorkspace: GetWorkspace,
  ) {
    this.#createWorkspace = createWorkspace;
    this.#listMyWorkspaces = listMyWorkspaces;
    this.#getWorkspace = getWorkspace;
  }

  @Post()
  @HttpCode(201)
  async create(
    @ValidBody(CreateWorkspaceRequest) body: CreateWorkspaceRequest,
    @Headers("idempotency-key") rawIdempotencyKey: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() request: ClientRequest,
  ): Promise<WorkspaceResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createWorkspace.execute({
      userId: UserId.create(principal.userId),
      slug: body.slug,
      name: body.name,
      timeZone: body.time_zone,
      ip: request.ip === "" ? null : request.ip,
      // The hash is of the validated body, so a replay is matched on what the API accepted.
      idempotency: key === undefined ? undefined : { key, requestHash: requestHashOf(body) },
    });
    return toCreatedWorkspaceResponse(result);
  }

  @Get()
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentPrincipal() principal: Principal,
  ): Promise<WorkspacePageResponse> {
    const result = await this.#listMyWorkspaces.execute({
      userId: UserId.create(principal.userId),
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toWorkspacePageResponse(result);
  }

  @Get(":ws")
  @RequireWorkspaceAction("read")
  async get(
    @CurrentWorkspace() workspaceId: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<WorkspaceResponse> {
    const { workspace, role } = await this.#getWorkspace.execute({
      workspaceId: WorkspaceId.create(workspaceId),
      userId: UserId.create(principal.userId),
    });
    return toWorkspaceResponse(workspace, role);
  }
}
