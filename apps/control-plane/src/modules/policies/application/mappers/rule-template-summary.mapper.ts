import type { IRuleTemplate } from "../ports/repositories/rule-template.repository.port.ts";
import type { IRuleTemplateSummary } from "../ports/use-cases/list-rule-templates.use-case.port.ts";

export function toRuleTemplateSummary(template: IRuleTemplate): IRuleTemplateSummary {
  return {
    id: template.id.value,
    key: template.key,
    templateVersion: template.templateVersion,
    category: template.category,
    name: template.name,
    description: template.description,
    expressionTemplate: template.expressionTemplate,
    parameters: template.parameters.map((parameter) => ({
      name: parameter.name,
      type: parameter.type,
      default: parameter.default,
    })),
    defaultAction: template.defaultAction,
  };
}
