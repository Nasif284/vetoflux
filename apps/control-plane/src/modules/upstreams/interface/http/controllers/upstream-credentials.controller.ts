import { Controller, Inject, Param, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type WorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import {
  ROTATE_UPSTREAM_CREDENTIAL,
  type RotateUpstreamCredential,
} from "../../../application/ports/use-cases/rotate-upstream-credential.use-case.port.ts";
import { UpstreamCredentialsEndpoints } from "../endpoints/upstream-credentials.endpoints.ts";
import { parseUpstreamId } from "../ids/upstream-id.ts";
import { toUpstreamResponse } from "../presenters/upstream.presenter.ts";
import { RotateUpstreamCredentialRequest } from "../schemas/rotate-upstream-credential.request.ts";
import type { UpstreamResponse } from "../schemas/upstream.response.ts";

interface ClientRequest {
  ip: string;
}

@ApiTags("upstreams")
@Controller("workspaces/:ws/upstreams/:upstreamId/credentials")
export class UpstreamCredentialsController {
  readonly #rotateCredential: RotateUpstreamCredential;

  constructor(@Inject(ROTATE_UPSTREAM_CREDENTIAL) rotateCredential: RotateUpstreamCredential) {
    this.#rotateCredential = rotateCredential;
  }

  @Post()
  @Endpoint(UpstreamCredentialsEndpoints.rotate)
  async rotate(
    @Param("upstreamId") rawUpstreamId: string,
    @ValidBody(RotateUpstreamCredentialRequest) body: RotateUpstreamCredentialRequest,
    @CurrentWorkspaceContext() context: WorkspaceContext,
    @Req() request: ClientRequest,
  ): Promise<UpstreamResponse> {
    const result = await this.#rotateCredential.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      upstreamId: parseUpstreamId(rawUpstreamId),
      authType: body.authType,
      authHeaderName: body.authHeaderName,
      credential: body.credential,
    });
    return toUpstreamResponse(result);
  }
}
