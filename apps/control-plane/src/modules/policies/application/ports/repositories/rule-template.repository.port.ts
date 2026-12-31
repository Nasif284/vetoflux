import type { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import type { TemplateCategory } from "../../../domain/enums/template-category.enum.ts";
import type { TemplateParameterType } from "../../../domain/enums/template-parameter-type.enum.ts";
import type { RuleTemplateId } from "../../../domain/value-objects/rule-template-id.value-object.ts";

export interface IRuleTemplateParameter {
  name: string;
  type: TemplateParameterType;
  default: string | number | null;
}

export interface IRuleTemplate {
  id: RuleTemplateId;
  key: string;
  templateVersion: number;
  category: TemplateCategory;
  name: string;
  description: string;
  expressionTemplate: string;
  parameters: readonly IRuleTemplateParameter[];
  defaultAction: RuleAction;
}

export interface IRuleTemplatesPage {
  items: IRuleTemplate[];
  totalItems: number;
}

export interface IRuleTemplateRepository {
  /** Active templates only, the newest active version of each key, by key. */
  listNewest(
    filter: { category: TemplateCategory | null },
    pagination: Pagination,
  ): Promise<IRuleTemplatesPage>;

  /** The ids that name no template, active or not. */
  findUnknown(ids: readonly RuleTemplateId[]): Promise<RuleTemplateId[]>;
}
