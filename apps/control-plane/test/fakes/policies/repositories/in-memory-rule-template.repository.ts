import type {
  IRuleTemplate,
  IRuleTemplateRepository,
  IRuleTemplatesPage,
} from "../../../../src/modules/policies/application/ports/repositories/rule-template.repository.port.ts";
import type { TemplateCategory } from "../../../../src/modules/policies/domain/enums/template-category.enum.ts";
import type { RuleTemplateId } from "../../../../src/modules/policies/domain/value-objects/rule-template-id.value-object.ts";
import type { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import type { InMemoryPoliciesStore } from "./in-memory-policies-store.ts";

export class InMemoryRuleTemplateRepository implements IRuleTemplateRepository {
  readonly #store: InMemoryPoliciesStore;

  constructor(store: InMemoryPoliciesStore) {
    this.#store = store;
  }

  listNewest(
    filter: { category: TemplateCategory | null },
    pagination: Pagination,
  ): Promise<IRuleTemplatesPage> {
    this.#store.calls.push("templates.listNewest");
    const newest = new Map<string, IRuleTemplate>();
    const active = this.#store.templates
      .filter((template) => template.isActive)
      .sort((a, b) => a.templateVersion - b.templateVersion);
    for (const stored of active) {
      newest.set(stored.key, {
        id: stored.id,
        key: stored.key,
        templateVersion: stored.templateVersion,
        category: stored.category,
        name: stored.name,
        description: stored.description,
        expressionTemplate: stored.expressionTemplate,
        parameters: stored.parameters,
        defaultAction: stored.defaultAction,
      });
    }
    const matching = [...newest.values()]
      .filter((template) => filter.category === null || template.category === filter.category)
      .sort((a, b) => (a.key < b.key ? -1 : 1));
    const items = matching.slice(pagination.offset, pagination.offset + pagination.limit);
    return Promise.resolve({ items, totalItems: matching.length });
  }

  findUnknown(ids: readonly RuleTemplateId[]): Promise<RuleTemplateId[]> {
    this.#store.calls.push("templates.findUnknown");
    return Promise.resolve(
      ids.filter((id) => !this.#store.templates.some((template) => template.id.equals(id))),
    );
  }
}
