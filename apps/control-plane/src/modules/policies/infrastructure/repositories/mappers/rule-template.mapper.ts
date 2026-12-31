import type { RuleTemplate as RuleTemplateRow } from "../../../../../generated/prisma/client.ts";
import type {
  IRuleTemplate,
  IRuleTemplateParameter,
} from "../../../application/ports/repositories/rule-template.repository.port.ts";
import { RULE_ACTION_VALUES } from "../../../domain/enums/rule-action.enum.ts";
import { TEMPLATE_CATEGORY_VALUES } from "../../../domain/enums/template-category.enum.ts";
import { TEMPLATE_PARAMETER_TYPE_VALUES } from "../../../domain/enums/template-parameter-type.enum.ts";
import { RuleTemplateId } from "../../../domain/value-objects/rule-template-id.value-object.ts";
import { oneOf } from "./stored-value.ts";

function toParameter(raw: unknown): IRuleTemplateParameter {
  const { name, type, default: preset } = Object(raw) as Partial<Record<string, unknown>>;
  if (typeof name !== "string" || typeof type !== "string") {
    throw new Error("A template parameter has no name or type.");
  }
  if (typeof preset !== "string" && typeof preset !== "number" && preset !== null) {
    throw new Error("A template parameter has an unknown default.");
  }
  return {
    name,
    type: oneOf(TEMPLATE_PARAMETER_TYPE_VALUES, type, "parameters.type"),
    default: preset,
  };
}

export const RuleTemplateMapper = {
  toDomain(row: RuleTemplateRow): IRuleTemplate {
    try {
      if (!Array.isArray(row.parameters)) {
        throw new Error("The template parameters are not a list.");
      }
      return {
        id: RuleTemplateId.create(row.id),
        key: row.templateKey,
        templateVersion: row.templateVersion,
        category: oneOf(TEMPLATE_CATEGORY_VALUES, row.category, "category"),
        name: row.name,
        description: row.description,
        expressionTemplate: row.expressionTemplate,
        parameters: row.parameters.map(toParameter),
        defaultAction: oneOf(RULE_ACTION_VALUES, row.defaultAction, "default_action"),
      };
    } catch (error) {
      throw new Error("A stored rule template row is not valid.", {
        cause: error,
      });
    }
  },
};
