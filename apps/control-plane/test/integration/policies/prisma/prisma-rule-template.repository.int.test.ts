import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import {
  TemplateCategories,
  type TemplateCategory,
} from "../../../../src/modules/policies/domain/enums/template-category.enum.ts";
import { RuleTemplateId } from "../../../../src/modules/policies/domain/value-objects/rule-template-id.value-object.ts";
import { PrismaRuleTemplateRepository } from "../../../../src/modules/policies/infrastructure/repositories/prisma-rule-template.repository.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl, rowId } from "../../upstreams/upstreams-seed.ts";

const EXTRA_KEY = "zz-test-template";
const SEEDED = 8;

describe("PrismaRuleTemplateRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let app: PrismaClient;
  let repository: PrismaRuleTemplateRepository;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"));
    repository = new PrismaRuleTemplateRepository(app);
  });

  afterEach(async () => {
    await admin.ruleTemplate.deleteMany({ where: { templateKey: EXTRA_KEY } });
  });

  afterAll(async () => {
    await Promise.all([admin.$disconnect(), app.$disconnect()]);
  });

  async function addTemplate(
    n: number,
    templateVersion: number,
    overrides: { isActive?: boolean; parameters?: object; category?: TemplateCategory } = {},
  ): Promise<void> {
    await admin.ruleTemplate.create({
      data: {
        id: rowId(n),
        templateKey: EXTRA_KEY,
        templateVersion,
        category: TemplateCategories.SQL,
        name: `Version ${String(templateVersion)}`,
        description: "For this test.",
        expressionTemplate: "true",
        parameters: [],
        defaultAction: "block",
        ...overrides,
      },
    });
  }

  const everything = Pagination.create(1, 100);

  it("lists the seeded templates by key, without a workspace context", async () => {
    const { items, totalItems } = await repository.listNewest({ category: null }, everything);

    const keys = items.map((item) => item.key);
    expect(totalItems).toBe(SEEDED);
    expect(keys).toHaveLength(SEEDED);
    expect(keys).toEqual([...keys].sort());
  });

  it("filters by category", async () => {
    const { items, totalItems } = await repository.listNewest(
      { category: TemplateCategories.SQL },
      everything,
    );

    expect(items.length).toBeGreaterThan(0);
    expect(totalItems).toBe(items.length);
    expect(new Set(items.map((item) => item.category))).toEqual(new Set([TemplateCategories.SQL]));
  });

  it("cuts pages and counts all templates", async () => {
    const first = await repository.listNewest({ category: null }, Pagination.create(1, 5));
    const second = await repository.listNewest({ category: null }, Pagination.create(2, 5));

    expect([first.items.length, second.items.length]).toEqual([5, SEEDED - 5]);
    expect([first.totalItems, second.totalItems]).toEqual([SEEDED, SEEDED]);
    expect(new Set([...first.items, ...second.items].map((item) => item.key)).size).toBe(SEEDED);
  });

  it("gives only the newest active version of a template", async () => {
    await addTemplate(801, 1);
    await addTemplate(802, 2);
    await addTemplate(803, 3, { isActive: false });

    const { items, totalItems } = await repository.listNewest({ category: null }, everything);

    expect(totalItems).toBe(SEEDED + 1);
    expect(items.filter((item) => item.key === EXTRA_KEY).map((item) => item.name)).toEqual([
      "Version 2",
    ]);
  });

  it("does not list an old version under the category that the newest one left", async () => {
    await addTemplate(801, 1);
    await addTemplate(802, 2, { category: TemplateCategories.GENERAL });
    const keysIn = async (category: TemplateCategory) =>
      (await repository.listNewest({ category }, everything)).items.map((item) => item.key);

    expect(await keysIn(TemplateCategories.SQL)).not.toContain(EXTRA_KEY);
    expect(await keysIn(TemplateCategories.GENERAL)).toContain(EXTRA_KEY);
  });

  it("refuses a stored template whose parameters have an unknown shape", async () => {
    await addTemplate(801, 1, { parameters: [{ name: "limit", type: "regex", default: null }] });

    await expect(repository.listNewest({ category: null }, everything)).rejects.toThrow(
      "A stored rule template row is not valid.",
    );
  });

  it("finds the ids that no template has; an older or inactive version is still known", async () => {
    await addTemplate(801, 1, { isActive: false });
    const ids = [rowId(801), rowId(899)].map((id) => RuleTemplateId.create(id));

    const unknown = await repository.findUnknown(ids);

    expect(unknown.map((id) => id.value)).toEqual([rowId(899)]);
  });
});
