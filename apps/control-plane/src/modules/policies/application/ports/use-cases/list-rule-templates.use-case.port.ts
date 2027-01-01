import type { IPageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import type { TemplateCategory } from "../../../domain/enums/template-category.enum.ts";
import type { TemplateParameterType } from "../../../domain/enums/template-parameter-type.enum.ts";

export interface IListRuleTemplatesInput {
  category?: TemplateCategory;
  page?: number;
  limit?: number;
}

export interface IRuleTemplateSummary {
  id: string;
  key: string;
  templateVersion: number;
  category: TemplateCategory;
  name: string;
  description: string;
  expressionTemplate: string;
  parameters: { name: string; type: TemplateParameterType; default: string | number | null }[];
  defaultAction: RuleAction;
}

export interface IListRuleTemplatesResult extends IPageInfo {
  items: IRuleTemplateSummary[];
}

export interface IListRuleTemplates {
  execute(input: IListRuleTemplatesInput): Promise<IListRuleTemplatesResult>;
}

export const LIST_RULE_TEMPLATES = Symbol("ListRuleTemplates");
