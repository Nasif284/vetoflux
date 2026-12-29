import { Controller, Delete, Get, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import {
  ValidBody,
  ValidQuery,
} from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  ADD_UPSTREAM,
  type IAddUpstream,
} from "../../../application/ports/use-cases/add-upstream.use-case.port.ts";
import {
  ARCHIVE_UPSTREAM,
  type IArchiveUpstream,
} from "../../../application/ports/use-cases/archive-upstream.use-case.port.ts";
import {
  GET_UPSTREAM,
  type IGetUpstream,
} from "../../../application/ports/use-cases/get-upstream.use-case.port.ts";
import {
  LIST_UPSTREAMS,
  type IListUpstreams,
} from "../../../application/ports/use-cases/list-upstreams.use-case.port.ts";
import {
  UPDATE_UPSTREAM,
  type IUpdateUpstream,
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
import type { IUpstreamDetailResponse } from "../schemas/upstream-detail.response.ts";
import type { IUpstreamResponse } from "../schemas/upstream.response.ts";

interface IClientRequest {
  ip: string;
}

@ApiTags("upstreams")
@Controller("workspaces/:ws/upstreams")
export class UpstreamsController {
  readonly #addUpstream: IAddUpstream;
  readonly #listUpstreams: IListUpstreams;
  readonly #getUpstream: IGetUpstream;
  readonly #updateUpstream: IUpdateUpstream;
  readonly #archiveUpstream: IArchiveUpstream;

  constructor(
    @Inject(ADD_UPSTREAM) addUpstream: IAddUpstream,
    @Inject(LIST_UPSTREAMS) listUpstreams: IListUpstreams,
    @Inject(GET_UPSTREAM) getUpstream: IGetUpstream,
    @Inject(UPDATE_UPSTREAM) updateUpstream: IUpdateUpstream,
    @Inject(ARCHIVE_UPSTREAM) archiveUpstream: IArchiveUpstream,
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IUpstreamResponse> {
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IUpstreamResponse>> {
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IUpstreamDetailResponse> {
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IUpstreamResponse> {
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
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IUpstreamResponse> {
    const result = await this.#archiveUpstream.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      upstreamId: parseUpstreamId(rawUpstreamId),
    });
    return toUpstreamResponse(result);
  }
}
