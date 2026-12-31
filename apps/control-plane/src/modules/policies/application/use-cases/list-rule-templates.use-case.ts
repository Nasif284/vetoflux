import { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import { toRuleTemplateSummary } from "../mappers/rule-template-summary.mapper.ts";
import type { IRuleTemplateRepository } from "../ports/repositories/rule-template.repository.port.ts";
import type {
  IListRuleTemplates,
  IListRuleTemplatesInput,
  IListRuleTemplatesResult,
} from "../ports/use-cases/list-rule-templates.use-case.port.ts";

export class ListRuleTemplatesUseCase implements IListRuleTemplates {
  readonly #templates: IRuleTemplateRepository;

  constructor(deps: { templates: IRuleTemplateRepository }) {
    this.#templates = deps.templates;
  }

  async execute(input: IListRuleTemplatesInput): Promise<IListRuleTemplatesResult> {
    const pagination = Pagination.create(input.page, input.limit);
    const { items, totalItems } = await this.#templates.listNewest(
      { category: input.category ?? null },
      pagination,
    );
    return {
      items: items.map(toRuleTemplateSummary),
      ...pagination.pageInfo(totalItems),
    };
  }
}
