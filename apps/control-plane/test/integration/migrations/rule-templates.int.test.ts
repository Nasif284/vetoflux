import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const VERSION_A = rowId(600);
const RULE_A = rowId(700);
const NEW_TEMPLATE = rowId(800);
const UNKNOWN_TEMPLATE = rowId(899);

const PERMISSION_DENIED = /permission denied/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const FOREIGN_KEY_VIOLATION = /foreign ?key|23503/i;

const CATEGORIES = ["sql", "payments", "pii", "injection", "budget", "general"];
const ACTIONS = ["allow", "block", "require_approval", "log_only"];
const PARAMETER_TYPES = ["number", "text", "route"];
const PLACEHOLDER = /\{\{(\w+)\}\}/g;
const ROLLBACK = "rolled back on purpose";

// The eight templates of s4-policies §4.7, sorted by key.
const SEEDS = [
  {
    key: "block-tool",
    category: "general",
    expression: "tool.name == {{tool}}",
  },
  {
    key: "pii-block-external",
    category: "pii",
    expression: "tool.sends_external && pii.found",
  },
  {
    key: "pii-block-india-ids",
    category: "pii",
    expression: 'tool.sends_external && ("IN_PAN" in pii.kinds || "IN_AADHAAR" in pii.kinds)',
  },
  {
    key: "production-block-writes",
    category: "general",
    expression: 'agent.environment == "production" && tool.writes_data',
  },
  {
    key: "refund-limit",
    category: "payments",
    expression: "tool.name == {{tool}} && (!has(args.amount) || args.amount > {{limit}})",
  },
  {
    key: "sql-block-delete-without-where",
    category: "sql",
    expression:
      "tool.name == {{tool}} && (!has(args.query) || " +
      'sql.statement(args.query) in ["truncate", "merge"] || ' +
      '(sql.statement(args.query) in ["delete", "update"] && !sql.has_where(args.query)))',
  },
  {
    key: "sql-block-drop",
    category: "sql",
    expression:
      "tool.name == {{tool}} && (!has(args.query) || " +
      'sql.statement(args.query) in ["drop", "truncate", "alter"])',
  },
  {
    key: "untrusted-block-writes",
    category: "injection",
    expression: "session.read_untrusted && tool.writes_data",
  },
];

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface ITemplateSeed {
  key: string;
  category: string;
  defaultAction: string;
  templateVersion: number;
}

const TEMPLATE_SEED: ITemplateSeed = {
  key: "test-template",
  category: "general",
  defaultAction: "block",
  templateVersion: 1,
};

interface ITemplateRow {
  template_key: string;
  category: string;
  name: string;
  description: string;
  expression_template: string;
  parameters: { name: string; type: string; default: string | number | null }[];
  default_action: string;
  template_version: number;
  is_active: boolean;
}

function insertTemplate(db: Queryable, overrides: Partial<ITemplateSeed> = {}): Promise<number> {
  const row = { ...TEMPLATE_SEED, ...overrides };
  return db.$executeRaw`
    INSERT INTO rule_templates (id, template_key, category, name, description,
      expression_template, parameters, default_action, template_version)
    VALUES (${NEW_TEMPLATE}::uuid, ${row.key}, ${row.category}, 'Test', 'A test template',
      'tool.writes_data', '[]'::jsonb, ${row.defaultAction}, ${row.templateVersion}::int)`;
}

function templates(db: Queryable): Promise<ITemplateRow[]> {
  return db.$queryRaw<ITemplateRow[]>`
    SELECT template_key, category, name, description, expression_template, parameters,
      default_action, template_version, is_active
    FROM rule_templates ORDER BY template_key COLLATE "C"`;
}

describe("rule templates migration: rule_templates, grants and seeds", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  // The table is never truncated, so an accepted test row must not stay behind.
  async function insertAndRollBack(overrides: Partial<ITemplateSeed>): Promise<void> {
    await expect(
      admin.$transaction(async (tx) => {
        expect(await insertTemplate(tx, overrides)).toBe(1);
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  it("seeds exactly the eight templates of the spec, active, at version 1", async () => {
    const rows = await templates(admin);

    expect(
      rows.map((row) => ({
        key: row.template_key,
        category: row.category,
        expression: row.expression_template,
        action: row.default_action,
        version: row.template_version,
        active: row.is_active,
      })),
    ).toEqual(SEEDS.map((seed) => ({ ...seed, action: "block", version: 1, active: true })));
    for (const row of rows) {
      expect(row.name).not.toBe("");
      expect(row.description).not.toBe("");
    }
  });

  it("describes every placeholder with exactly one parameter, and no other", async () => {
    const rows = await templates(admin);

    expect(rows).toHaveLength(SEEDS.length);
    for (const row of rows) {
      const used = [...row.expression_template.matchAll(PLACEHOLDER)].map((match) => match[1]);
      const described = row.parameters.map((parameter) => parameter.name);
      expect(described.toSorted(), row.template_key).toEqual([...new Set(used)].toSorted());
      for (const parameter of row.parameters) {
        expect(Object.keys(parameter).toSorted()).toEqual(["default", "name", "type"]);
        expect(PARAMETER_TYPES).toContain(parameter.type);
      }
    }
  });

  it("types the tool parameter as text and the refund limit as a number", async () => {
    const rows = await templates(admin);
    const refund = rows.find((row) => row.template_key === "refund-limit");

    expect(
      Object.fromEntries((refund?.parameters ?? []).map(({ name, type }) => [name, type])),
    ).toEqual({ tool: "text", limit: "number" });
  });

  it("lets s4_app read the templates without a workspace context", async () => {
    const rows = await templates(app);

    expect(rows.map((row) => row.template_key)).toEqual(SEEDS.map((seed) => seed.key));
  });

  describe("s4_app has SELECT only", () => {
    it.each<[string, (db: Queryable) => Promise<number>]>([
      ["INSERT", (db) => insertTemplate(db)],
      ["UPDATE", (db) => db.$executeRaw`UPDATE rule_templates SET expression_template = 'false'`],
      ["DELETE", (db) => db.$executeRaw`DELETE FROM rule_templates`],
    ])("refuses %s", async (_command, run) => {
      await expect(run(app)).rejects.toThrow(PERMISSION_DENIED);
    });
  });

  describe.each(["s4_system", "s4_publisher", "s4_relay"])("%s", (login) => {
    it("has no right on rule_templates", async () => {
      const other = connect(requireUrl(urls, login));

      for (const run of [
        (db: Queryable): Promise<unknown> => templates(db),
        (db: Queryable): Promise<unknown> => insertTemplate(db),
        (db: Queryable): Promise<unknown> =>
          db.$executeRaw`UPDATE rule_templates SET is_active = false`,
        (db: Queryable): Promise<unknown> => db.$executeRaw`DELETE FROM rule_templates`,
      ]) {
        await expect(run(other)).rejects.toThrow(PERMISSION_DENIED);
      }
    });
  });

  it.each<[string, Partial<ITemplateSeed>]>([
    ["an unknown category", { category: "network" }],
    ["an unknown default_action", { defaultAction: "mask" }],
    ["template_version 0", { templateVersion: 0 }],
  ])("refuses %s", async (_label, row) => {
    await expect(insertTemplate(admin, row)).rejects.toThrow(CHECK_VIOLATION);
  });

  it.each(CATEGORIES)("accepts the category %s", async (category) => {
    await insertAndRollBack({ category });
  });

  it.each(ACTIONS)("accepts the default_action %s", async (defaultAction) => {
    await insertAndRollBack({ defaultAction });
  });

  it("is unique by template_key and template_version together", async () => {
    await expect(insertTemplate(admin, { key: "block-tool" })).rejects.toThrow(UNIQUE_VIOLATION);
    await insertAndRollBack({ key: "block-tool", templateVersion: 2 });
  });

  describe("policy_rules.template_id", () => {
    const context = { workspaceId: WORKSPACE_A, userId: USER_A };

    beforeEach(async () => {
      await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
      await admin.$executeRaw`
        INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at,
          version)
        VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now(), 1)`;
      await admin.$executeRaw`
        INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
        VALUES (${WORKSPACE_A}::uuid, 'workspace-a', 'A', 'active', ${USER_A}::uuid, now())`;
    });

    async function insertRuleFrom(templateId: string): Promise<number> {
      return withWorkspace(app, context, async (tx) => {
        await tx.$executeRaw`
          INSERT INTO policy_versions (id, workspace_id, version_no, status, updated_at)
          VALUES (${VERSION_A}::uuid, ${WORKSPACE_A}::uuid, 1, 'draft', now())`;
        return tx.$executeRaw`
          INSERT INTO policy_rules (id, workspace_id, policy_version_id, rule_key, name,
            expression, action, template_id)
          VALUES (${RULE_A}::uuid, ${WORKSPACE_A}::uuid, ${VERSION_A}::uuid, 'from-template',
            'From a template', 'tool.writes_data', 'block', ${templateId}::uuid)`;
      });
    }

    it("refuses an id that is no template", async () => {
      await expect(insertRuleFrom(UNKNOWN_TEMPLATE)).rejects.toThrow(FOREIGN_KEY_VIOLATION);
    });

    it("accepts the id of a seeded template", async () => {
      const rows = await admin.$queryRaw<{ id: string }[]>`
        SELECT id FROM rule_templates WHERE template_key = 'block-tool'`;

      expect(await insertRuleFrom(rows[0]?.id ?? UNKNOWN_TEMPLATE)).toBe(1);
    });
  });
});
