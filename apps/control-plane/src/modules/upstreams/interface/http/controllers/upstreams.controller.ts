import { Controller, Delete, Get, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { Page } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  ADD_UPSTREAM,
  type AddUpstream,
} from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import {
  ARCHIVE_UPSTREAM,
  type ArchiveUpstream,
} from "../../../application/ports/use-cases/archive-upstream.use-case.port.ts";
import {
  GET_UPSTREAM,
  type GetUpstream,
} from "../../../application/ports/use-cases/get-upstream.use-case.port.ts";
import {
  LIST_UPSTREAMS,
  type ListUpstreams,
} from "../../../application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  UPDATE_UPSTREAM,
  type UpdateUpstream,
} from "../../../application/ports/use-cases/update-upstream.use-case.port.ts";
import { UpstreamsEndpoints } from "../endpoints/upstreams.endpoints.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import {
  toUpstreamDetailResponse,
  toUpstreamPage,
  toUpstreamResponse,
} from "../presenters/upstream.presenter.ts";
import { AddUpstreamRequest } from "../schemas/add-upstream.request.ts";
import { ListUpstreamsRequest } from "../schemas/list-upstreams.request.ts";
import { UpdateUpstreamRequest } from "../schemas/update-upstream.request.ts";
import type { UpstreamDetailResponse } from "../schemas/upstream-detail.response.ts";
import type { UpstreamResponse } from "../schemas/upstream.response.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("upstreams")
@Controller("workspaces/:ws/upstreams")
export class UpstreamsController {
  readonly #addUpstream: AddUpstream;
  readonly #listUpstreams: ListUpstreams;
  readonly #getUpstream: GetUpstream;
  readonly #updateUpstream: UpdateUpstream;
  readonly #archiveUpstream: ArchiveUpstream;

  constructor(
    @Inject(ADD_UPSTREAM) addUpstream: AddUpstream,
    @Inject(LIST_UPSTREAMS) listUpstreams: ListUpstreams,
    @Inject(GET_UPSTREAM) getUpstream: GetUpstream,
    @Inject(UPDATE_UPSTREAM) updateUpstream: UpdateUpstream,
    @Inject(ARCHIVE_UPSTREAM) archiveUpstream: ArchiveUpstream,
  ) {
    this.#addUpstream = addUpstream;
    this.#listUpstreams = listUpstreams;
    this.#getUpstream = getUpstream;
    this.#updateUpstream = updateUpstream;
    this.#archiveUpstream = archiveUpstream;
  }

  @Post()
  @Endpoint(UpstreamsEndpoints.add)
  async add(
    @ValidBody(AddUpstreamRequest) body: AddUpstreamRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<UpstreamResponse> {
    const result = await this.#addUpstream.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      name: body.name,
      kind: body.kind,
      provider: body.provider,
      baseUrl: body.baseUrl,
      transport: body.transport,
      authType: body.authType,
      authHeaderName: body.authHeaderName,
      credential: body.credential,
    });
    return toUpstreamResponse(result);
  }

  @Get()
  @Endpoint(UpstreamsEndpoints.list)
  async list(
    @ValidQuery(ListUpstreamsRequest) query: ListUpstreamsRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<Page<UpstreamResponse>> {
    const result = await this.#listUpstreams.execute({
      ...context,
      kind: query.kind,
      ...paginationOf(query),
    });
    return toUpstreamPage(result);
  }

  @Get(":upstreamId")
  @Endpoint(UpstreamsEndpoints.get)
  async get(
    @Param("upstreamId") rawUpstreamId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<UpstreamDetailResponse> {
    const result = await this.#getUpstream.execute({
      ...context,
      upstreamId: parseUpstreamId(rawUpstreamId),
    });
    return toUpstreamDetailResponse(result);
  }

  @Patch(":upstreamId")
  @Endpoint(UpstreamsEndpoints.update)
  async update(
    @Param("upstreamId") rawUpstreamId: string,
    @ValidBody(UpdateUpstreamRequest) body: UpdateUpstreamRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<UpstreamResponse> {
    const result = await this.#updateUpstream.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      upstreamId: parseUpstreamId(rawUpstreamId),
      version: body.version,
      baseUrl: body.baseUrl,
      transport: body.transport,
      status: body.status,
      credential: body.credential,
    });
    return toUpstreamResponse(result);
  }

  @Delete(":upstreamId")
  @Endpoint(UpstreamsEndpoints.archive)
  async archive(
    @Param("upstreamId") rawUpstreamId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<UpstreamResponse> {
    const result = await this.#archiveUpstream.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      upstreamId: parseUpstreamId(rawUpstreamId),
    });
    return toUpstreamResponse(result);
  }
}
