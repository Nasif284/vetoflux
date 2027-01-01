import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  InMemoryPoliciesStore,
  type IStoredRuleTemplate,
} from "../../../../../test/fakes/policies/repositories/in-memory-policies-store.ts";
import { InMemoryRuleTemplateRepository } from "../../../../../test/fakes/policies/repositories/in-memory-rule-template.repository.ts";
import { rejectionOf } from "../../../../../test/unit/domain-failure.ts";
import { RuleActions } from "../../domain/enums/rule-action.enum.ts";
import {
  TemplateCategories,
  type TemplateCategory,
} from "../../domain/enums/template-category.enum.ts";
import { TemplateParameterTypes } from "../../domain/enums/template-parameter-type.enum.ts";
import { RuleTemplateId } from "../../domain/value-objects/rule-template-id.value-object.ts";
import { ListRuleTemplatesUseCase } from "./list-rule-templates.use-case.ts";

function template(
  id: number,
  key: string,
  category: TemplateCategory,
  overrides: { templateVersion?: number; isActive?: boolean } = {},
): IStoredRuleTemplate {
  const suffix = id.toString(16).padStart(12, "0");
  return {
    id: RuleTemplateId.create(`0193a5e0-3333-7000-8000-${suffix}`),
    key,
    templateVersion: overrides.templateVersion ?? 1,
    category,
    name: `Name of ${key}`,
    description: `Description of ${key}`,
    expressionTemplate: "tool.name == {{tool}}",
    parameters: [{ name: "tool", type: TemplateParameterTypes.TEXT, default: null }],
    defaultAction: RuleActions.BLOCK,
    isActive: overrides.isActive ?? true,
  };
}

function setup() {
  const store = new InMemoryPoliciesStore();
  const listRuleTemplates = new ListRuleTemplatesUseCase({
    templates: new InMemoryRuleTemplateRepository(store),
  });
  store.templates = [
    template(1, "sql-block-drop", TemplateCategories.SQL),
    template(2, "block-tool", TemplateCategories.GENERAL),
    template(3, "block-tool", TemplateCategories.GENERAL, { templateVersion: 2 }),
    template(4, "retired", TemplateCategories.SQL, { isActive: false }),
  ];
  return { store, listRuleTemplates };
}

describe("ListRuleTemplates", () => {
  it.each([
    ["page", { page: 0 }],
    ["limit", { limit: 101 }],
  ])("refuses an out-of-range %s before reading", async (field, input) => {
    const { listRuleTemplates, store } = setup();

    const error = await rejectionOf(listRuleTemplates.execute(input));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field, rule: ErrorRules.RANGE }]);
    expect(store.calls).toEqual([]);
  });

  it("lists the newest active version of each key, by key, with page information", async () => {
    const { listRuleTemplates } = setup();

    const result = await listRuleTemplates.execute({});

    expect(result).toMatchObject({ page: 1, limit: 50, totalItems: 2, totalPages: 1 });
    expect(result.items.map((item) => [item.key, item.templateVersion])).toEqual([
      ["block-tool", 2],
      ["sql-block-drop", 1],
    ]);
  });

  it("filters by category and maps a template to plain values", async () => {
    const { listRuleTemplates } = setup();

    const result = await listRuleTemplates.execute({ category: TemplateCategories.SQL });

    expect(result.items).toStrictEqual([
      {
        id: "0193a5e0-3333-7000-8000-000000000001",
        key: "sql-block-drop",
        templateVersion: 1,
        category: TemplateCategories.SQL,
        name: "Name of sql-block-drop",
        description: "Description of sql-block-drop",
        expressionTemplate: "tool.name == {{tool}}",
        parameters: [{ name: "tool", type: TemplateParameterTypes.TEXT, default: null }],
        defaultAction: RuleActions.BLOCK,
      },
    ]);
  });

  it("pages the list", async () => {
    const { listRuleTemplates } = setup();

    const result = await listRuleTemplates.execute({ page: 2, limit: 1 });

    expect(result).toMatchObject({ page: 2, limit: 1, totalItems: 2, totalPages: 2 });
    expect(result.items.map((item) => item.key)).toEqual(["sql-block-drop"]);
  });
});
