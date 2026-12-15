import { Controller, Get, Headers, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CREATE_WORKSPACE,
  type CreateWorkspace,
} from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import {
  GET_WORKSPACE,
  type GetWorkspace,
} from "../../../application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import {
  LIST_MY_WORKSPACES,
  type ListMyWorkspaces,
} from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../decorators/workspace-context.decorator.ts";
import { WorkspacesEndpoints } from "../endpoints/workspaces.endpoints.ts";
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

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

@ApiTags("workspaces")
@Controller("workspaces")
export class WorkspacesController {
  readonly #createWorkspace: CreateWorkspace;
  readonly #listMyWorkspaces: ListMyWorkspaces;
  readonly #getWorkspace: GetWorkspace;

  constructor(
    @Inject(CREATE_WORKSPACE) createWorkspace: CreateWorkspace,
    @Inject(LIST_MY_WORKSPACES) listMyWorkspaces: ListMyWorkspaces,
    @Inject(GET_WORKSPACE) getWorkspace: GetWorkspace,
  ) {
    this.#createWorkspace = createWorkspace;
    this.#listMyWorkspaces = listMyWorkspaces;
    this.#getWorkspace = getWorkspace;
  }

  @Post()
  @Endpoint(WorkspacesEndpoints.create)
  async create(
    @ValidBody(CreateWorkspaceRequest) body: CreateWorkspaceRequest,
    @Headers("idempotency-key") rawIdempotencyKey: unknown,
    @CurrentUserId() userId: UserId,
    @Req() request: ClientRequest,
  ): Promise<WorkspaceResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createWorkspace.execute({
      userId,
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
  @Endpoint(WorkspacesEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentUserId() userId: UserId,
  ): Promise<WorkspacePageResponse> {
    const result = await this.#listMyWorkspaces.execute({
      userId,
      limit: query.limit === undefined ? undefined : Number(query.limit),
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
    });
    return toWorkspacePageResponse(result);
  }

  @Get(":ws")
  @Endpoint(WorkspacesEndpoints.get)
  async get(@CurrentWorkspaceContext() context: WorkspaceContext): Promise<WorkspaceResponse> {
    const { workspace, role } = await this.#getWorkspace.execute(context);
    return toWorkspaceResponse(workspace, role);
  }
}
