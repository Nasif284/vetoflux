import { Controller, Get, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Endpoint } from "../../../../../shared/interface/http/decorators/endpoint.decorator.ts";
import { ValidQuery } from "../../../../../shared/interface/http/decorators/valid-body.decorator.ts";
import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import { paginationOf } from "../../../../../shared/interface/http/schemas/page.request.ts";
import {
  LIST_RULE_TEMPLATES,
  type IListRuleTemplates,
} from "../../../application/ports/use-cases/list-rule-templates.use-case.port.ts";
import { RuleTemplatesEndpoints } from "../endpoints/rule-templates.endpoints.ts";
import { toRuleTemplatePage } from "../presenters/rule-template.presenter.ts";
import { ListRuleTemplatesRequest } from "../schemas/list-rule-templates.request.ts";
import type { IRuleTemplateResponse } from "../schemas/rule-template.response.ts";

@ApiTags("policies")
@Controller("rule-templates")
export class RuleTemplatesController {
  readonly #listRuleTemplates: IListRuleTemplates;

  constructor(@Inject(LIST_RULE_TEMPLATES) listRuleTemplates: IListRuleTemplates) {
    this.#listRuleTemplates = listRuleTemplates;
  }

  @Get()
  @Endpoint(RuleTemplatesEndpoints.list)
  async list(
    @ValidQuery(ListRuleTemplatesRequest) query: ListRuleTemplatesRequest,
  ): Promise<IPage<IRuleTemplateResponse>> {
    const result = await this.#listRuleTemplates.execute({
      category: query.category,
      ...paginationOf(query),
    });
    return toRuleTemplatePage(result);
  }
}
