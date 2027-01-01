import { Controller, Delete, Get, Inject, Post, Put, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidBody } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import {
  CurrentWorkspaceContext,
  type IWorkspaceContext,
} from "../../../../../shared/interface/http/decorators/workspace-context.decorator.ts";
import {
  CREATE_DRAFT,
  type ICreateDraft,
} from "../../../application/ports/use-cases/create-draft.use-case.port.ts";
import {
  DISCARD_DRAFT,
  type IDiscardDraft,
} from "../../../application/ports/use-cases/discard-draft.use-case.port.ts";
import {
  GET_DRAFT,
  type IGetDraft,
} from "../../../application/ports/use-cases/get-draft.use-case.port.ts";
import {
  PUBLISH_DRAFT,
  type IPublishDraft,
} from "../../../application/ports/use-cases/publish-draft.use-case.port.ts";
import {
  UPDATE_DRAFT,
  type IPolicyRuleInput,
  type IUpdateDraft,
} from "../../../application/ports/use-cases/update-draft.use-case.port.ts";
import {
  VALIDATE_DRAFT,
  type IValidateDraft,
} from "../../../application/ports/use-cases/validate-draft.use-case.port.ts";
import { PolicyDraftsEndpoints } from "../endpoints/policy-drafts.endpoints.ts";
import { toRuleTemplateUuid } from "../ids/rule-template-id.ts";
import { toDraftValidationResponse } from "../presenters/draft-validation.presenter.ts";
import { toPolicyVersionResponse } from "../presenters/policy-version.presenter.ts";
import { CreateDraftRequest } from "../schemas/create-draft.request.ts";
import type { IDraftValidationResponse } from "../schemas/draft-validation.response.ts";
import type { PolicyRuleRequest } from "../schemas/policy-rule.request.ts";
import type { IPolicyVersionResponse } from "../schemas/policy-version.response.ts";
import { PublishDraftRequest } from "../schemas/publish-draft.request.ts";
import { UpdateDraftRequest } from "../schemas/update-draft.request.ts";

interface IClientRequest {
  id: string;
  ip: string;
}

function toRuleInput(rule: PolicyRuleRequest): IPolicyRuleInput {
  return {
    ruleKey: rule.ruleKey,
    name: rule.name,
    description: rule.description,
    priority: rule.priority,
    expression: rule.expression,
    action: rule.action,
    approvalRoute: rule.approvalRoute,
    agentMessage: rule.agentMessage,
    templateId: rule.templateId === undefined ? undefined : toRuleTemplateUuid(rule.templateId),
    isEnabled: rule.isEnabled,
  };
}

@ApiTags("policies")
@Controller("workspaces/:ws/policies/draft")
export class PolicyDraftsController {
  readonly #createDraft: ICreateDraft;
  readonly #getDraft: IGetDraft;
  readonly #updateDraft: IUpdateDraft;
  readonly #discardDraft: IDiscardDraft;
  readonly #validateDraft: IValidateDraft;
  readonly #publishDraft: IPublishDraft;

  constructor(
    @Inject(CREATE_DRAFT) createDraft: ICreateDraft,
    @Inject(GET_DRAFT) getDraft: IGetDraft,
    @Inject(UPDATE_DRAFT) updateDraft: IUpdateDraft,
    @Inject(DISCARD_DRAFT) discardDraft: IDiscardDraft,
    @Inject(VALIDATE_DRAFT) validateDraft: IValidateDraft,
    @Inject(PUBLISH_DRAFT) publishDraft: IPublishDraft,
  ) {
    this.#createDraft = createDraft;
    this.#getDraft = getDraft;
    this.#updateDraft = updateDraft;
    this.#discardDraft = discardDraft;
    this.#validateDraft = validateDraft;
    this.#publishDraft = publishDraft;
  }

  @Post()
  @Endpoint(PolicyDraftsEndpoints.create)
  async create(
    @ValidBody(CreateDraftRequest) body: CreateDraftRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IPolicyVersionResponse> {
    const result = await this.#createDraft.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      fromVersionNo: body.fromVersionNo,
    });
    return toPolicyVersionResponse(result);
  }

  @Get()
  @Endpoint(PolicyDraftsEndpoints.get)
  async get(
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPolicyVersionResponse> {
    const result = await this.#getDraft.execute({ ...context });
    return toPolicyVersionResponse(result);
  }

  @Put()
  @Endpoint(PolicyDraftsEndpoints.update)
  async update(
    @ValidBody(UpdateDraftRequest) body: UpdateDraftRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
  ): Promise<IPolicyVersionResponse> {
    const result = await this.#updateDraft.execute({
      ...context,
      version: body.version,
      rules: body.rules.map(toRuleInput),
    });
    return toPolicyVersionResponse(result);
  }

  @Delete()
  @Endpoint(PolicyDraftsEndpoints.discard)
  async discard(
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<void> {
    await this.#discardDraft.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
    });
  }

  @Post("validate")
  @Endpoint(PolicyDraftsEndpoints.validate)
  async validate(
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IDraftValidationResponse> {
    const result = await this.#validateDraft.execute({ ...context, requestId: request.id });
    return toDraftValidationResponse(result);
  }

  @Post("publish")
  @Endpoint(PolicyDraftsEndpoints.publish)
  async publish(
    @ValidBody(PublishDraftRequest) body: PublishDraftRequest,
    @CurrentWorkspaceContext() context: IWorkspaceContext,
    @Req() request: IClientRequest,
  ): Promise<IPolicyVersionResponse> {
    const result = await this.#publishDraft.execute({
      ...context,
      ip: request.ip === "" ? null : request.ip,
      requestId: request.id,
      version: body.version,
      changeNote: body.changeNote,
    });
    return toPolicyVersionResponse(result);
  }
}
