import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  IListRuleTemplatesResult,
  IRuleTemplateSummary,
} from "../../../application/ports/use-cases/list-rule-templates.use-case.port.ts";
import { toPublicRuleTemplateId } from "../ids/rule-template-id.ts";
import type { IRuleTemplateResponse } from "../schemas/rule-template.response.ts";

function toRuleTemplateResponse(summary: IRuleTemplateSummary): IRuleTemplateResponse {
  return {
    id: toPublicRuleTemplateId(summary.id),
    key: summary.key,
    templateVersion: summary.templateVersion,
    category: summary.category,
    name: summary.name,
    description: summary.description,
    expressionTemplate: summary.expressionTemplate,
    parameters: summary.parameters,
    defaultAction: summary.defaultAction,
  };
}

export function toRuleTemplatePage(result: IListRuleTemplatesResult): IPage<IRuleTemplateResponse> {
  return {
    data: result.items.map(toRuleTemplateResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}
