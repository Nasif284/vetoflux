import { Controller, Get, Headers, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentUserId } from "../../../../../shared/interface/http/decorators/current-user-id.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CREATE_WORKSPACE,
  type ICreateWorkspace,
} from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import {
  GET_WORKSPACE,
  type IGetWorkspace,
} from "../../../application/ports/use-cases/workspaces/get-workspace.use-case.port.ts";
import {
  LIST_MY_WORKSPACES,
  type IListMyWorkspaces,
} from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import { WorkspacesEndpoints } from "../endpoints/workspaces.endpoints.ts";
import { readIdempotencyKey, requestHashOf } from "../idempotency/idempotency-key.ts";
import {
  toCreatedWorkspaceResponse,
  toWorkspacePage,
  toWorkspaceResponse,
} from "../presenters/workspace.presenter.ts";
import { CreateWorkspaceRequest } from "../schemas/create-workspace.request.ts";
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";
import type { IWorkspaceResponse } from "../schemas/workspace.response.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("workspaces")
@Controller("workspaces")
export class WorkspacesController {
  readonly #createWorkspace: ICreateWorkspace;
  readonly #listMyWorkspaces: IListMyWorkspaces;
  readonly #getWorkspace: IGetWorkspace;

  constructor(
    @Inject(CREATE_WORKSPACE) createWorkspace: ICreateWorkspace,
    @Inject(LIST_MY_WORKSPACES) listMyWorkspaces: IListMyWorkspaces,
    @Inject(GET_WORKSPACE) getWorkspace: IGetWorkspace,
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
    @Req() request: IClientRequest,
  ): Promise<IWorkspaceResponse> {
    const key = readIdempotencyKey(rawIdempotencyKey);
    const result = await this.#createWorkspace.execute({
      userId,
      slug: body.slug,
      name: body.name,
      timeZone: body.timeZone,
      ip: request.ip === "" ? null : request.ip,
      idempotency: key === undefined ? undefined : { key, requestHash: requestHashOf(body) },
    });
    return toCreatedWorkspaceResponse(result);
  }

  @Get()
  @Endpoint(WorkspacesEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentUserId() userId: UserId,
  ): Promise<IPage<IWorkspaceResponse>> {
    const result = await this.#listMyWorkspaces.execute({
      userId,
      ...paginationOf(query),
    });
    return toWorkspacePage(result);
  }

  @Get(":ws")
  @Endpoint(WorkspacesEndpoints.get)
  async get(@CurrentWorkspaceContext() context: IWorkspaceContext): Promise<IWorkspaceResponse> {
    const { workspace, role } = await this.#getWorkspace.execute(context);
    return toWorkspaceResponse(workspace, role);
  }
}
