import { Controller, Get, Inject, Param } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import {
  PageRequest,
  paginationOf,
} from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  GET_ACTIVE_POLICY,
  type IGetActivePolicy,
} from "../../../application/ports/use-cases/get-active-policy.use-case.port.ts";
import {
  GET_POLICY_VERSION,
  type IGetPolicyVersion,
} from "../../../application/ports/use-cases/get-policy-version.use-case.port.ts";
import {
  LIST_POLICY_VERSIONS,
  type IListPolicyVersions,
} from "../../../application/ports/use-cases/list-policy-versions.use-case.port.ts";
import { PolicyVersionsEndpoints } from "../endpoints/policy-versions.endpoints.ts";
import { parsePolicyVersionNo } from "../ids/policy-version-no.ts";
import {
  toPolicyVersionPage,
  toPolicyVersionResponse,
} from "../presenters/policy-version.presenter.ts";
import type {
  IPolicyVersionResponse,
  IPolicyVersionSummaryResponse,
} from "../schemas/policy-version.response.ts";

@ApiTags("policies")
@Controller("workspaces/:ws/policies")
export class PolicyVersionsController {
  readonly #getActivePolicy: IGetActivePolicy;
  readonly #listPolicyVersions: IListPolicyVersions;
  readonly #getPolicyVersion: IGetPolicyVersion;

  constructor(
    @Inject(GET_ACTIVE_POLICY) getActivePolicy: IGetActivePolicy,
    @Inject(LIST_POLICY_VERSIONS) listPolicyVersions: IListPolicyVersions,
    @Inject(GET_POLICY_VERSION) getPolicyVersion: IGetPolicyVersion,
  ) {
    this.#getActivePolicy = getActivePolicy;
    this.#listPolicyVersions = listPolicyVersions;
    this.#getPolicyVersion = getPolicyVersion;
  }

  @Get("active")
  @Endpoint(PolicyVersionsEndpoints.getActive)
  async getActive(
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPolicyVersionResponse> {
    return toPolicyVersionResponse(await this.#getActivePolicy.execute({ ...context }));
  }

  @Get("versions")
  @Endpoint(PolicyVersionsEndpoints.list)
  async list(
    @ValidQuery(PageRequest) query: PageRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPage<IPolicyVersionSummaryResponse>> {
    const result = await this.#listPolicyVersions.execute({ ...context, ...paginationOf(query) });
    return toPolicyVersionPage(result);
  }

  @Get("versions/:versionNo")
  @Endpoint(PolicyVersionsEndpoints.get)
  async get(
    @Param("versionNo") rawVersionNo: string,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPolicyVersionResponse> {
    const result = await this.#getPolicyVersion.execute({
      ...context,
      versionNo: parsePolicyVersionNo(rawVersionNo),
    });
    return toPolicyVersionResponse(result);
  }
}
