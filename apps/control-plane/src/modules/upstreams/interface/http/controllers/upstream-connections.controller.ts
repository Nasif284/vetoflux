import { Controller, Inject, Param, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import {
  SYNC_UPSTREAM_TOOLS,
  type SyncUpstreamTools,
} from "../../../application/ports/use-cases/tools/sync-upstream-tools.use-case.port.ts";
import {
  TEST_UPSTREAM_CONNECTION,
  type TestUpstreamConnection,
} from "../../../application/ports/use-cases/tools/test-upstream-connection.use-case.port.ts";
import { UpstreamConnectionsEndpoints } from "../endpoints/upstream-connections.endpoints.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import {
  toConnectionTestResponse,
  toSyncResultResponse,
} from "../presenters/sync-result.presenter.ts";
import type { ConnectionTestResponse } from "../schemas/connection-test.response.ts";
import type { SyncResultResponse } from "../schemas/sync-result.response.ts";
import { TestUpstreamConnectionRequest } from "../schemas/test-upstream-connection.request.ts";

@ApiTags("upstreams")
@Controller("workspaces/:ws/upstreams")
export class UpstreamConnectionsController {
  readonly #testConnection: TestUpstreamConnection;
  readonly #syncTools: SyncUpstreamTools;

  constructor(
    @Inject(TEST_UPSTREAM_CONNECTION) testConnection: TestUpstreamConnection,
    @Inject(SYNC_UPSTREAM_TOOLS) syncTools: SyncUpstreamTools,
  ) {
    this.#testConnection = testConnection;
    this.#syncTools = syncTools;
  }

  @Post("test")
  @Endpoint(UpstreamConnectionsEndpoints.test)
  async test(
    @ValidBody(TestUpstreamConnectionRequest) body: TestUpstreamConnectionRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<ConnectionTestResponse> {
    const result = await this.#testConnection.execute({
      workspaceId: context.workspaceId,
      kind: body.kind,
      baseUrl: body.baseUrl,
      transport: body.transport,
      authType: body.authType,
      authHeaderName: body.authHeaderName,
      credential: body.credential,
    });
    return toConnectionTestResponse(result);
  }

  @Post(":upstreamId/sync-tools")
  @Endpoint(UpstreamConnectionsEndpoints.syncTools)
  async syncTools(
    @Param("upstreamId") rawUpstreamId: string,
    @CurrentWorkspaceContext() context: WorkspaceContext,
  ): Promise<SyncResultResponse> {
    const result = await this.#syncTools.execute({
      ...context,
      upstreamId: parseUpstreamId(rawUpstreamId),
    });
    return toSyncResultResponse(result);
  }
}
