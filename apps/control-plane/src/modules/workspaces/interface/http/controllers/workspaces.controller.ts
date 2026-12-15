import { ErrorCodes } from "@vetoflux/errors";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { ApiErrors } from "../../../../../shared/interface/http/decorators/api-errors.decorator.ts";
import { Controller, Get, Headers, HttpCode, HttpStatus, Inject, Post, Req } from "@nestjs/common";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { CurrentPrincipal } from "../../../../../shared/interface/http/decorators/current-principal.decorator.ts";
import { CurrentWorkspace } from "../../../../../shared/interface/http/decorators/current-workspace.decorator.ts";
import { RequireWorkspaceAction } from "../../../../../shared/interface/http/decorators/require-workspace-action.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { Principal } from "../../../../../shared/interface/http/guards/authentication.guard.ts";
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
import {
  type WorkspacePageResponse,
  WorkspacePageResponseDoc,
} from "../schemas/workspace-page.response.ts";
import { type WorkspaceResponse, WorkspaceResponseDoc } from "../schemas/workspace.response.ts";
import { WorkspaceActions } from "../../../domain/enums/workspace-action.enum.ts";

// Structural type, no Fastify import; `ip` honours TRUSTED_PROXY_CIDRS (app.factory.ts).
interface ClientRequest {
  ip: string;
}

// No route here is @Public(): every one needs a signed-in user.
@ApiTags("workspaces")
@ApiBearerAuth()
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
  @HttpCode(HttpStatus.CREATED)
  @ApiBody({ type: CreateWorkspaceRequest })
  @ApiHeader({
    name: "Idempotency-Key",
    required: false,
    description: "1–255 printable ASCII characters; a repeat returns the first answer.",
  })
  @ApiCreatedResponse({ type: WorkspaceResponseDoc })
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.VALIDATION_FAILED,
    ErrorCodes.PAYLOAD_TOO_LARGE,
    ErrorCodes.CONFLICT,
    ErrorCodes.RATE_LIMITED,
  )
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
  @ApiQuery({ type: PageRequest })
  @ApiOkResponse({ type: WorkspacePageResponseDoc })
  @ApiErrors(ErrorCodes.UNAUTHENTICATED, ErrorCodes.TOKEN_EXPIRED, ErrorCodes.VALIDATION_FAILED)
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
  @RequireWorkspaceAction(WorkspaceActions.READ)
  @ApiParam({
    name: "ws",
    schema: { type: "string", pattern: "^ws_[0-9a-f-]{36}$" },
    description: "Workspace id.",
  })
  @ApiOkResponse({ type: WorkspaceResponseDoc })
  @ApiErrors(
    ErrorCodes.UNAUTHENTICATED,
    ErrorCodes.TOKEN_EXPIRED,
    ErrorCodes.NOT_FOUND,
    ErrorCodes.FORBIDDEN,
  )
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
