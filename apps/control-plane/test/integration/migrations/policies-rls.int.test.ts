import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
// Owns no workspace, so this user can be deleted.
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

const VERSION_A = rowId(600);
const VERSION_A2 = rowId(601);
const VERSION_A3 = rowId(602);
const VERSION_B = rowId(610);
const NEW_VERSION = rowId(690);
const RULE_A = rowId(700);
const RULE_B = rowId(710);
const NEW_RULE = rowId(790);

const PERMISSION_DENIED = /permission denied/i;
const RLS_REFUSED = /row-level security|42501/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const FOREIGN_KEY_VIOLATION = /foreign ?key|23503/i;
// Both parts are needed: a missing table's error also says "policy".
const TRIGGER_REFUSED = /23001[\s\S]*policy/i;
const LOCK_TIMEOUT = /55P03|lock timeout/i;
// A BEFORE trigger runs ahead of row-level security, so either of the two may refuse.
const RLS_OR_TRIGGER = /row-level security|42501|23001/i;

const DRAFT = "draft";
const PUBLISHED = "published";
const SUPERSEDED = "superseded";
const DISCARDED = "discarded";

const BLOCK = "block";
const REQUIRE_APPROVAL = "require_approval";

const MAX_BUNDLE_BYTES = 262_144;
const MAX_EXPRESSION_BYTES = 4_096;
const BUNDLE = Buffer.from("compiled-bundle");
const OTHER_BUNDLE = Buffer.from("another-bundle");
const AT = new Date("2026-01-02T00:00:00Z");

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface IVersionSeed {
  status: string;
  versionNo: number;
  basedOnVersionId: string | null;
  changeNote: string | null;
  bundle: Buffer | null;
  // "computed" stores the SHA-256 of the bundle.
  hash: Buffer | null | "computed";
  validatedAt: Date | null;
  publishedBy: string | null;
  publishedAt: Date | null;
  createdBy: string | null;
}

const DRAFT_SEED: IVersionSeed = {
  status: DRAFT,
  versionNo: 1,
  basedOnVersionId: null,
  changeNote: null,
  bundle: null,
  hash: "computed",
  validatedAt: null,
  publishedBy: null,
  publishedAt: null,
  createdBy: USER_A,
};

const COMPILED: Partial<IVersionSeed> = { bundle: BUNDLE, validatedAt: AT };

const PUBLISHED_SEED: Partial<IVersionSeed> = {
  ...COMPILED,
  status: PUBLISHED,
  changeNote: "first policy",
  publishedBy: USER_A,
  publishedAt: AT,
};

interface IRuleSeed {
  ruleKey: string;
  name: string;
  description: string | null;
  expression: string;
  action: string;
  approvalRoute: string | null;
  agentMessage: string | null;
}

const RULE_SEED: IRuleSeed = {
  ruleKey: "block-tool",
  name: "Block a tool",
  description: null,
  expression: 'tool.name == "drop_table"',
  action: BLOCK,
  approvalRoute: null,
  agentMessage: null,
};

interface IVersionRow {
  id: string;
  workspace_id: string;
  version_no: number;
  status: string;
  change_note: string | null;
  created_by: string | null;
  published_by: string | null;
  version: number;
}

function insertVersion(
  db: Queryable,
  id: string,
  workspaceId: string,
  overrides: Partial<IVersionSeed> = {},
): Promise<number> {
  const row = { ...DRAFT_SEED, ...overrides };
  const computed = row.hash === "computed";
  const hash = row.hash === "computed" ? null : row.hash;
  return db.$executeRaw`
    INSERT INTO policy_versions (id, workspace_id, version_no, status, based_on_version_id,
      change_note, compiled_bundle, bundle_hash, validated_at, published_by, published_at,
      created_by, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${row.versionNo}::int, ${row.status},
      ${row.basedOnVersionId}::uuid, ${row.changeNote}, ${row.bundle}::bytea,
      CASE WHEN ${computed}::boolean THEN sha256(${row.bundle}::bytea) ELSE ${hash}::bytea END,
      ${row.validatedAt}::timestamptz, ${row.publishedBy}::uuid, ${row.publishedAt}::timestamptz,
      ${row.createdBy}::uuid, now())`;
}

function insertRule(
  db: Queryable,
  id: string,
  workspaceId: string,
  versionId: string,
  overrides: Partial<IRuleSeed> = {},
): Promise<number> {
  const row = { ...RULE_SEED, ...overrides };
  return db.$executeRaw`
    INSERT INTO policy_rules (id, workspace_id, policy_version_id, rule_key, name, description,
      expression, action, approval_route, agent_message)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${versionId}::uuid, ${row.ruleKey}, ${row.name},
      ${row.description}, ${row.expression}, ${row.action}, ${row.approvalRoute},
      ${row.agentMessage})`;
}

function storeBundle(db: Queryable, versionId: string): Promise<number> {
  return db.$executeRaw`
    UPDATE policy_versions
    SET compiled_bundle = ${BUNDLE}::bytea, bundle_hash = sha256(${BUNDLE}::bytea),
      validated_at = ${AT}::timestamptz
    WHERE id = ${versionId}::uuid`;
}

function publish(db: Queryable, versionId: string, publisher = USER_A): Promise<number> {
  return db.$executeRaw`
    UPDATE policy_versions
    SET status = ${PUBLISHED}, compiled_bundle = ${BUNDLE}::bytea,
      bundle_hash = sha256(${BUNDLE}::bytea), validated_at = ${AT}::timestamptz,
      change_note = 'first policy', published_by = ${publisher}::uuid,
      published_at = ${AT}::timestamptz, updated_at = now()
    WHERE id = ${versionId}::uuid`;
}

function setStatus(db: Queryable, versionId: string, status: string): Promise<number> {
  return db.$executeRaw`
    UPDATE policy_versions SET status = ${status} WHERE id = ${versionId}::uuid`;
}

function versionIds(db: Queryable): Promise<{ id: string }[]> {
  return db.$queryRaw<{ id: string }[]>`SELECT id FROM policy_versions ORDER BY id`;
}

function ruleIds(db: Queryable): Promise<{ id: string }[]> {
  return db.$queryRaw<{ id: string }[]>`SELECT id FROM policy_rules ORDER BY id`;
}

async function seedTenants(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
  for (const [id, email] of [
    [USER_A, "alice@example.com"],
    [USER_B, "bob@example.com"],
    [USER_C, "carol@example.com"],
  ]) {
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at,
        version)
      VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now(), 1)`;
  }
  for (const [id, slug, owner] of [
    [WORKSPACE_A, "workspace-a", USER_A],
    [WORKSPACE_B, "workspace-b", USER_B],
  ]) {
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${id}::uuid, ${slug}, 'Test Workspace', 'active', ${owner}::uuid, now())`;
  }
}

describe("policies migration: policy_versions, policy_rules, RLS, grants and triggers", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  const contextA = { workspaceId: WORKSPACE_A, userId: USER_A };

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function inA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, contextA, work);
  }

  // Rules go in while the version is a draft, then it is moved on as the life cycle allows.
  async function seedVersion(
    id: string,
    workspaceId: string,
    status: string,
    versionNo: number,
    ruleId: string,
  ): Promise<void> {
    await insertVersion(admin, id, workspaceId, { versionNo });
    await insertRule(admin, ruleId, workspaceId, id);
    if (status === PUBLISHED || status === SUPERSEDED) {
      await publish(admin, id);
    }
    if (status === SUPERSEDED || status === DISCARDED) {
      await setStatus(admin, id, status);
    }
  }

  async function seedBothDrafts(): Promise<void> {
    await seedVersion(VERSION_A, WORKSPACE_A, DRAFT, 1, RULE_A);
    await seedVersion(VERSION_B, WORKSPACE_B, DRAFT, 1, RULE_B);
  }

  async function versionRow(id: string): Promise<IVersionRow | undefined> {
    const rows = await admin.$queryRaw<IVersionRow[]>`
      SELECT id, workspace_id, version_no, status, change_note, created_by, published_by, version
      FROM policy_versions WHERE id = ${id}::uuid`;
    return rows[0];
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedTenants(admin);
  });

  it("enables and forces RLS on policy_versions and policy_rules", async () => {
    const tables = await admin.$queryRaw<{ name: string; enabled: boolean; forced: boolean }[]>`
      SELECT relname::text AS name, relrowsecurity AS enabled, relforcerowsecurity AS forced
      FROM pg_class
      WHERE oid IN (to_regclass('public.policy_versions'), to_regclass('public.policy_rules'))
      ORDER BY relname`;

    expect(tables).toEqual([
      { name: "policy_rules", enabled: true, forced: true },
      { name: "policy_versions", enabled: true, forced: true },
    ]);
  });

  it("workspace A cannot read, insert, change or delete a policy version or rule of workspace B", async () => {
    await seedBothDrafts();

    expect(await inA(versionIds)).toEqual([{ id: VERSION_A }]);
    expect(await inA(ruleIds)).toEqual([{ id: RULE_A }]);
    await expect(
      inA((tx) => insertVersion(tx, NEW_VERSION, WORKSPACE_B, { versionNo: 2 })),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      inA((tx) => insertRule(tx, NEW_RULE, WORKSPACE_B, VERSION_B, { ruleKey: "intruder" })),
    ).rejects.toThrow(RLS_OR_TRIGGER);
    expect(await inA((tx) => setStatus(tx, VERSION_B, DISCARDED))).toBe(0);
    await expect(
      inA((tx) => tx.$executeRaw`DELETE FROM policy_versions WHERE id = ${VERSION_B}::uuid`),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      inA((tx) => tx.$executeRaw`UPDATE policy_rules SET name = 'x' WHERE id = ${RULE_B}::uuid`),
    ).rejects.toThrow(PERMISSION_DENIED);
    expect(
      await inA((tx) => tx.$executeRaw`DELETE FROM policy_rules WHERE id = ${RULE_B}::uuid`),
    ).toBe(0);

    expect((await versionRow(VERSION_B))?.status).toBe(DRAFT);
    expect(await versionIds(admin)).toEqual([{ id: VERSION_A }, { id: VERSION_B }]);
    expect(await ruleIds(admin)).toEqual([{ id: RULE_A }, { id: RULE_B }]);
  });

  it("no workspace context means no rows and no writes", async () => {
    await seedBothDrafts();
    const noContext = [
      <T>(work: (db: Queryable) => Promise<T>) => work(app),
      <T>(work: (db: Queryable) => Promise<T>) => withUser(app, USER_A, work),
    ];

    for (const run of noContext) {
      expect(await run(versionIds)).toEqual([]);
      expect(await run(ruleIds)).toEqual([]);
      await expect(
        run((db) => insertVersion(db, NEW_VERSION, WORKSPACE_A, { versionNo: 2 })),
      ).rejects.toThrow(RLS_REFUSED);
      await expect(
        run((db) => insertRule(db, NEW_RULE, WORKSPACE_A, VERSION_A, { ruleKey: "intruder" })),
      ).rejects.toThrow(RLS_OR_TRIGGER);
      expect(await run((db) => setStatus(db, VERSION_A, DISCARDED))).toBe(0);
      expect(await run((db) => db.$executeRaw`DELETE FROM policy_rules`)).toBe(0);
    }

    expect((await versionRow(VERSION_A))?.status).toBe(DRAFT);
    expect(await ruleIds(admin)).toEqual([{ id: RULE_A }, { id: RULE_B }]);
  });

  describe("a published version cannot be changed, except to superseded", () => {
    const changes: readonly [string, (db: Queryable) => Promise<number>][] = [
      [
        "id",
        (db) => db.$executeRaw`UPDATE policy_versions SET id = ${NEW_VERSION}::uuid
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "workspace_id",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET workspace_id = ${WORKSPACE_B}::uuid WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "version_no",
        (db) => db.$executeRaw`UPDATE policy_versions SET version_no = 9
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "based_on_version_id",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET based_on_version_id = ${VERSION_A2}::uuid WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "change_note",
        (db) => db.$executeRaw`UPDATE policy_versions SET change_note = 'rewritten'
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "compiled_bundle",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET compiled_bundle = ${OTHER_BUNDLE}::bytea WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "bundle_hash",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET bundle_hash = sha256(${OTHER_BUNDLE}::bytea) WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "validated_at",
        (db) => db.$executeRaw`UPDATE policy_versions SET validated_at = now()
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "published_by",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET published_by = ${USER_B}::uuid WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "published_at",
        (db) => db.$executeRaw`UPDATE policy_versions SET published_at = now()
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "created_by",
        (db) => db.$executeRaw`UPDATE policy_versions
        SET created_by = ${USER_B}::uuid WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "created_at",
        (db) => db.$executeRaw`UPDATE policy_versions SET created_at = now()
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "updated_at",
        (db) => db.$executeRaw`UPDATE policy_versions SET updated_at = now()
        WHERE id = ${VERSION_A}::uuid`,
      ],
      [
        "version",
        (db) => db.$executeRaw`UPDATE policy_versions SET version = version + 1
        WHERE id = ${VERSION_A}::uuid`,
      ],
      ["status to draft", (db) => setStatus(db, VERSION_A, DRAFT)],
      ["status to discarded", (db) => setStatus(db, VERSION_A, DISCARDED)],
    ];

    it.each(changes)("%s", async (_column, change) => {
      await seedVersion(VERSION_A2, WORKSPACE_A, DISCARDED, 2, rowId(701));
      await seedVersion(VERSION_A, WORKSPACE_A, PUBLISHED, 1, RULE_A);

      // Run as admin, so the trigger and not a missing grant is what refuses.
      await expect(change(admin)).rejects.toThrow(TRIGGER_REFUSED);
      expect((await versionRow(VERSION_A))?.status).toBe(PUBLISHED);
    });

    it("s4_app can move it to superseded", async () => {
      await seedVersion(VERSION_A, WORKSPACE_A, PUBLISHED, 1, RULE_A);

      expect(await inA((tx) => setStatus(tx, VERSION_A, SUPERSEDED))).toBe(1);
      expect((await versionRow(VERSION_A))?.status).toBe(SUPERSEDED);
    });

    it("refuses another change in the same statement as superseded", async () => {
      await seedVersion(VERSION_A, WORKSPACE_A, PUBLISHED, 1, RULE_A);

      await expect(
        inA(
          (tx) => tx.$executeRaw`
            UPDATE policy_versions SET status = ${SUPERSEDED}, change_note = 'rewritten'
            WHERE id = ${VERSION_A}::uuid`,
        ),
      ).rejects.toThrow(TRIGGER_REFUSED);
      expect((await versionRow(VERSION_A))?.status).toBe(PUBLISHED);
    });
  });

  describe("status moves", () => {
    it.each([
      [DRAFT, SUPERSEDED],
      [SUPERSEDED, DRAFT],
      [SUPERSEDED, PUBLISHED],
      [SUPERSEDED, DISCARDED],
      [DISCARDED, DRAFT],
      [DISCARDED, PUBLISHED],
      [DISCARDED, SUPERSEDED],
    ])("refuses %s to %s", async (from, to) => {
      await seedVersion(VERSION_A, WORKSPACE_A, from, 1, RULE_A);

      await expect(setStatus(admin, VERSION_A, to)).rejects.toThrow(TRIGGER_REFUSED);
      expect((await versionRow(VERSION_A))?.status).toBe(from);
    });

    it.each(["change_note = 'rewritten'", "updated_at", "version"])(
      "refuses a change of %s on a superseded or discarded version",
      async (column) => {
        await seedVersion(VERSION_A, WORKSPACE_A, SUPERSEDED, 1, RULE_A);
        await seedVersion(VERSION_A2, WORKSPACE_A, DISCARDED, 2, rowId(701));
        const run = (id: string): Promise<number> => {
          if (column === "updated_at") {
            return admin.$executeRaw`
              UPDATE policy_versions SET updated_at = now() WHERE id = ${id}::uuid`;
          }
          if (column === "version") {
            return admin.$executeRaw`
              UPDATE policy_versions SET version = version + 1 WHERE id = ${id}::uuid`;
          }
          return admin.$executeRaw`
            UPDATE policy_versions SET change_note = 'rewritten' WHERE id = ${id}::uuid`;
        };

        for (const id of [VERSION_A, VERSION_A2]) {
          await expect(run(id)).rejects.toThrow(TRIGGER_REFUSED);
        }
      },
    );

    it("lets s4_app edit, publish and discard a draft", async () => {
      await insertVersion(admin, VERSION_A, WORKSPACE_A);
      await insertVersion(admin, VERSION_B, WORKSPACE_B);

      const edited = await inA(
        (tx) => tx.$executeRaw`
          UPDATE policy_versions
          SET change_note = 'work in progress', updated_at = now(), version = version + 1
          WHERE id = ${VERSION_A}::uuid`,
      );
      expect(edited).toBe(1);
      expect(await inA((tx) => publish(tx, VERSION_A))).toBe(1);
      await inA((tx) => insertVersion(tx, VERSION_A2, WORKSPACE_A, { versionNo: 2 }));
      expect(await inA((tx) => setStatus(tx, VERSION_A2, DISCARDED))).toBe(1);

      expect((await versionRow(VERSION_A))?.status).toBe(PUBLISHED);
      expect((await versionRow(VERSION_A2))?.status).toBe(DISCARDED);
    });

    it.each(["id", "workspace_id", "version_no"])("never changes %s of a draft", async (column) => {
      await insertVersion(admin, VERSION_A, WORKSPACE_A);
      const run = (): Promise<number> => {
        if (column === "id") {
          return admin.$executeRaw`UPDATE policy_versions SET id = ${NEW_VERSION}::uuid`;
        }
        if (column === "workspace_id") {
          return admin.$executeRaw`
            UPDATE policy_versions SET workspace_id = ${WORKSPACE_B}::uuid`;
        }
        return admin.$executeRaw`UPDATE policy_versions SET version_no = 9`;
      };

      await expect(run()).rejects.toThrow(TRIGGER_REFUSED);
    });
  });

  it("deleting the user who created and published a version works and nulls the columns", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A, { createdBy: USER_C });
    await publish(admin, VERSION_A, USER_C);

    expect(await admin.$executeRaw`DELETE FROM users WHERE id = ${USER_C}::uuid`).toBe(1);

    expect(await versionRow(VERSION_A)).toMatchObject({
      status: PUBLISHED,
      created_by: null,
      published_by: null,
    });
  });

  describe("rules of a published, superseded or discarded version cannot be added or removed", () => {
    it.each([PUBLISHED, SUPERSEDED, DISCARDED])("%s", async (status) => {
      await seedVersion(VERSION_A, WORKSPACE_A, status, 1, RULE_A);
      const add = (db: Queryable) =>
        insertRule(db, NEW_RULE, WORKSPACE_A, VERSION_A, { ruleKey: "added-later" });
      const remove = (db: Queryable) =>
        db.$executeRaw`DELETE FROM policy_rules WHERE id = ${RULE_A}::uuid`;

      for (const change of [add, remove]) {
        await expect(inA(change)).rejects.toThrow(TRIGGER_REFUSED);
        await expect(change(admin)).rejects.toThrow(TRIGGER_REFUSED);
      }
      expect(await ruleIds(admin)).toEqual([{ id: RULE_A }]);
    });
  });

  it("rules cannot change while the draft has a compiled bundle", async () => {
    await seedVersion(VERSION_A, WORKSPACE_A, DRAFT, 1, RULE_A);
    await storeBundle(admin, VERSION_A);
    const add = (db: Queryable) =>
      insertRule(db, NEW_RULE, WORKSPACE_A, VERSION_A, { ruleKey: "added-later" });
    const remove = (db: Queryable) => db.$executeRaw`DELETE FROM policy_rules`;

    for (const change of [add, remove]) {
      await expect(inA(change)).rejects.toThrow(TRIGGER_REFUSED);
      await expect(change(admin)).rejects.toThrow(TRIGGER_REFUSED);
    }

    await admin.$executeRaw`
      UPDATE policy_versions
      SET compiled_bundle = NULL, bundle_hash = NULL, validated_at = NULL`;
    expect(await inA(add)).toBe(1);
    expect(await inA(remove)).toBe(2);
  });

  it("refuses every UPDATE of a rule, even on a draft and for any login", async () => {
    await seedVersion(VERSION_A, WORKSPACE_A, DRAFT, 1, RULE_A);
    const update = (db: Queryable) => db.$executeRaw`UPDATE policy_rules SET is_enabled = false`;

    await expect(update(admin)).rejects.toThrow(TRIGGER_REFUSED);
    await expect(inA(update)).rejects.toThrow(PERMISSION_DENIED);
  });

  describe("a rule change and storing the bundle cannot overlap", () => {
    // The first transaction stays open while the second one tries, so the wait is certain.
    async function whileOpen(
      first: (tx: TransactionClient) => Promise<number>,
      second: (tx: TransactionClient) => Promise<number>,
    ): Promise<void> {
      await inA(async (tx) => {
        await first(tx);
        await expect(
          inA(async (other) => {
            await other.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
            return second(other);
          }),
        ).rejects.toThrow(LOCK_TIMEOUT);
      });
    }

    beforeEach(async () => {
      await insertVersion(admin, VERSION_A, WORKSPACE_A);
    });

    it("storing the bundle waits for an uncommitted rule", async () => {
      await whileOpen(
        (tx) => insertRule(tx, RULE_A, WORKSPACE_A, VERSION_A),
        (tx) => storeBundle(tx, VERSION_A),
      );
    });

    it("a new rule waits for an uncommitted bundle", async () => {
      await whileOpen(
        (tx) => storeBundle(tx, VERSION_A),
        (tx) => insertRule(tx, RULE_A, WORKSPACE_A, VERSION_A),
      );
    });
  });

  it("a bundle whose hash is not its SHA-256 is refused", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A);

    await expect(
      inA(
        (tx) => tx.$executeRaw`
          UPDATE policy_versions
          SET compiled_bundle = ${BUNDLE}::bytea, bundle_hash = sha256(${OTHER_BUNDLE}::bytea),
            validated_at = now()
          WHERE id = ${VERSION_A}::uuid`,
      ),
    ).rejects.toThrow(CHECK_VIOLATION);
    await expect(
      insertVersion(admin, VERSION_B, WORKSPACE_B, { ...COMPILED, hash: Buffer.alloc(32, 1) }),
    ).rejects.toThrow(CHECK_VIOLATION);
  });

  describe("CHECKs on policy_versions", () => {
    const published = (overrides: Partial<IVersionSeed>): Partial<IVersionSeed> => ({
      ...PUBLISHED_SEED,
      ...overrides,
    });
    const noBundle: Partial<IVersionSeed> = { bundle: null, hash: null, validatedAt: null };
    const bad: readonly [string, Partial<IVersionSeed>][] = [
      ["an unknown status", { status: "archived" }],
      ["version_no 0", { versionNo: 0 }],
      ["a 1,001-character change_note", { changeNote: "a".repeat(1001) }],
      ["a bundle without a hash", { ...COMPILED, hash: null }],
      ["a bundle without validated_at", { bundle: BUNDLE }],
      ["a hash without a bundle", { hash: Buffer.alloc(32, 1), validatedAt: AT }],
      ["validated_at without a bundle", { validatedAt: AT }],
      ["an empty bundle", { ...COMPILED, bundle: Buffer.alloc(0) }],
      ["a bundle over 256 KiB", { ...COMPILED, bundle: Buffer.alloc(MAX_BUNDLE_BYTES + 1, 1) }],
      ...[PUBLISHED, SUPERSEDED].flatMap((status): [string, Partial<IVersionSeed>][] => [
        [`${status} without a bundle`, published({ status, ...noBundle })],
        [`${status} without published_at`, published({ status, publishedAt: null })],
        [`${status} without a change_note`, published({ status, changeNote: null })],
        [`${status} with an empty change_note`, published({ status, changeNote: "" })],
      ]),
    ];

    it.each(bad)("refuses %s", async (_label, row) => {
      await expect(insertVersion(admin, VERSION_A, WORKSPACE_A, row)).rejects.toThrow(
        CHECK_VIOLATION,
      );
    });

    it("accepts a 256 KiB bundle and a change_note of 1,000 two-byte characters", async () => {
      const inserted = await insertVersion(admin, VERSION_A, WORKSPACE_A, {
        ...COMPILED,
        bundle: Buffer.alloc(MAX_BUNDLE_BYTES, 1),
        changeNote: "é".repeat(1000),
      });

      expect(inserted).toBe(1);
    });
  });

  it("a second draft in one workspace is refused", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A);

    await expect(
      inA((tx) => insertVersion(tx, VERSION_A2, WORKSPACE_A, { versionNo: 2 })),
    ).rejects.toThrow(UNIQUE_VIOLATION);
    expect(await insertVersion(admin, VERSION_B, WORKSPACE_B)).toBe(1);
  });

  it("refuses a second published version and a repeated version_no", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A, PUBLISHED_SEED);

    await expect(
      insertVersion(admin, VERSION_A2, WORKSPACE_A, { ...PUBLISHED_SEED, versionNo: 2 }),
    ).rejects.toThrow(UNIQUE_VIOLATION);
    await expect(insertVersion(admin, VERSION_A3, WORKSPACE_A)).rejects.toThrow(UNIQUE_VIOLATION);
  });

  it("based_on_version_id must be a version of the same workspace", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A, PUBLISHED_SEED);
    await insertVersion(admin, VERSION_B, WORKSPACE_B, PUBLISHED_SEED);

    await expect(
      inA((tx) =>
        insertVersion(tx, VERSION_A2, WORKSPACE_A, {
          versionNo: 2,
          basedOnVersionId: VERSION_B,
        }),
      ),
    ).rejects.toThrow(FOREIGN_KEY_VIOLATION);
    const inserted = await inA((tx) =>
      insertVersion(tx, VERSION_A2, WORKSPACE_A, { versionNo: 2, basedOnVersionId: VERSION_A }),
    );
    expect(inserted).toBe(1);
  });

  it("a rule cannot belong to a version of another workspace", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A);

    await expect(insertRule(admin, RULE_B, WORKSPACE_B, VERSION_A)).rejects.toThrow(
      /23503|23001|foreign ?key/i,
    );
    expect(await ruleIds(admin)).toEqual([]);
  });

  describe("s4_app cannot insert a version that is not an empty draft", () => {
    it.each<[string, Partial<IVersionSeed>]>([
      [PUBLISHED, PUBLISHED_SEED],
      [SUPERSEDED, { ...PUBLISHED_SEED, status: SUPERSEDED }],
      [DISCARDED, { status: DISCARDED }],
      ["a draft with a compiled bundle", COMPILED],
    ])("%s", async (_label, row) => {
      await expect(inA((tx) => insertVersion(tx, VERSION_A, WORKSPACE_A, row))).rejects.toThrow(
        RLS_REFUSED,
      );
      expect(await versionIds(admin)).toEqual([]);
    });
  });

  it("s4_app cannot write active_policy_version_id, and cannot delete a version", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A);

    await expect(
      inA(
        (tx) => tx.$executeRaw`
          UPDATE workspaces SET active_policy_version_id = ${VERSION_A}::uuid
          WHERE id = ${WORKSPACE_A}::uuid`,
      ),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(inA((tx) => tx.$executeRaw`DELETE FROM policy_versions`)).rejects.toThrow(
      PERMISSION_DENIED,
    );
    expect(await versionIds(admin)).toEqual([{ id: VERSION_A }]);
  });

  describe("s4_app cannot UPDATE the fixed columns of a version", () => {
    it.each<[string, (db: Queryable) => Promise<number>]>([
      ["id", (db) => db.$executeRaw`UPDATE policy_versions SET id = ${NEW_VERSION}::uuid`],
      [
        "workspace_id",
        (db) => db.$executeRaw`UPDATE policy_versions SET workspace_id = ${WORKSPACE_B}::uuid`,
      ],
      ["version_no", (db) => db.$executeRaw`UPDATE policy_versions SET version_no = 9`],
      ["created_by", (db) => db.$executeRaw`UPDATE policy_versions SET created_by = NULL`],
      ["created_at", (db) => db.$executeRaw`UPDATE policy_versions SET created_at = now()`],
    ])("%s", async (_column, run) => {
      await insertVersion(admin, VERSION_A, WORKSPACE_A);

      await expect(inA(run)).rejects.toThrow(PERMISSION_DENIED);
    });
  });

  it("s4_app can set the base of a draft after inserting it", async () => {
    await insertVersion(admin, VERSION_A, WORKSPACE_A, PUBLISHED_SEED);

    const updated = await inA(async (tx) => {
      await insertVersion(tx, VERSION_A2, WORKSPACE_A, { versionNo: 2 });
      return tx.$executeRaw`
        UPDATE policy_versions SET based_on_version_id = ${VERSION_A}::uuid
        WHERE id = ${VERSION_A2}::uuid`;
    });

    expect(updated).toBe(1);
  });

  const changesAndRuleReads: readonly ((db: Queryable) => Promise<unknown>)[] = [
    ruleIds,
    (db) => insertVersion(db, VERSION_A2, WORKSPACE_A, { versionNo: 2 }),
    (db) => insertRule(db, NEW_RULE, WORKSPACE_A, VERSION_A, { ruleKey: "new" }),
    (db) => setStatus(db, VERSION_A, DISCARDED),
    (db) => db.$executeRaw`UPDATE policy_rules SET name = 'x'`,
    (db) => db.$executeRaw`DELETE FROM policy_versions`,
    (db) => db.$executeRaw`DELETE FROM policy_rules`,
  ];

  async function expectDenied(
    login: string,
    runs: readonly ((db: Queryable) => Promise<unknown>)[],
  ): Promise<void> {
    await seedVersion(VERSION_A, WORKSPACE_A, DRAFT, 1, RULE_A);
    const other = connect(requireUrl(urls, login));

    for (const run of runs) {
      await expect(
        withWorkspace(other, contextA, (tx): Promise<unknown> => run(tx)),
      ).rejects.toThrow(PERMISSION_DENIED);
    }
  }

  describe.each(["s4_system", "s4_relay"])("%s", (login) => {
    it("has no right on policy_versions or policy_rules", async () => {
      await expectDenied(login, [versionIds, ...changesAndRuleReads]);
    });
  });

  describe("s4_publisher", () => {
    it("can change neither table nor read rules", async () => {
      await expectDenied("s4_publisher", changesAndRuleReads);
    });
  });

  describe("CHECKs on policy_rules", () => {
    beforeEach(async () => {
      await insertVersion(admin, VERSION_A, WORKSPACE_A);
    });

    const approval = (approvalRoute: string | null): Partial<IRuleSeed> => ({
      action: REQUIRE_APPROVAL,
      approvalRoute,
    });
    const bad: readonly [string, Partial<IRuleSeed>][] = [
      ["a 1-character rule_key", { ruleKey: "a" }],
      ["a 61-character rule_key", { ruleKey: "a".repeat(61) }],
      ["a rule_key with a capital letter", { ruleKey: "Block-tool" }],
      ["a rule_key with an underscore", { ruleKey: "block_tool" }],
      ["a rule_key with a newline at the end", { ruleKey: "block-tool\n" }],
      ["an empty name", { name: "" }],
      ["a 101-character name", { name: "a".repeat(101) }],
      ["a 1,001-character description", { description: "a".repeat(1001) }],
      ["an empty expression", { expression: "" }],
      ["an expression of 4,097 bytes", { expression: "a".repeat(MAX_EXPRESSION_BYTES + 1) }],
      ["2,049 two-byte characters as expression", { expression: "é".repeat(2049) }],
      ["an unknown action", { action: "mask" }],
      ["require_approval without a route", approval(null)],
      ["a route on block", { approvalRoute: "finance" }],
      ["a route on allow", { action: "allow", approvalRoute: "finance" }],
      ["a route on log_only", { action: "log_only", approvalRoute: "finance" }],
      ["a 1-character route", approval("a")],
      ["a 41-character route", approval("a".repeat(41))],
      ["a route with a capital letter", approval("Finance")],
      ["a 501-character agent_message", { agentMessage: "a".repeat(501) }],
    ];

    it.each(bad)("refuses %s", async (_label, rule) => {
      await expect(
        inA((tx) => insertRule(tx, RULE_A, WORKSPACE_A, VERSION_A, rule)),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it.each<[string, Partial<IRuleSeed>]>([
      [
        "the upper limits",
        {
          ...approval("a".repeat(40)),
          ruleKey: "a".repeat(60),
          name: "é".repeat(100),
          description: "é".repeat(1000),
          expression: "a".repeat(MAX_EXPRESSION_BYTES),
          agentMessage: "é".repeat(500),
        },
      ],
      ["the lower limits", { ...approval("a1"), ruleKey: "a1", name: "a", expression: "a" }],
      ["2,048 two-byte characters as expression", { expression: "é".repeat(2048) }],
      ["allow", { action: "allow" }],
      ["log_only", { action: "log_only" }],
    ])("accepts %s", async (_label, rule) => {
      expect(await inA((tx) => insertRule(tx, RULE_A, WORKSPACE_A, VERSION_A, rule))).toBe(1);
    });

    it("defaults priority to 100 and is_enabled to true", async () => {
      await insertRule(admin, RULE_A, WORKSPACE_A, VERSION_A);

      const rows = await admin.$queryRaw<{ priority: number; is_enabled: boolean }[]>`
        SELECT priority, is_enabled FROM policy_rules`;
      expect(rows).toEqual([{ priority: 100, is_enabled: true }]);
    });

    it("refuses a repeated rule_key in one version, but not in another one", async () => {
      await insertRule(admin, RULE_A, WORKSPACE_A, VERSION_A);
      await insertVersion(admin, VERSION_B, WORKSPACE_B);

      await expect(inA((tx) => insertRule(tx, NEW_RULE, WORKSPACE_A, VERSION_A))).rejects.toThrow(
        UNIQUE_VIOLATION,
      );
      expect(await insertRule(admin, RULE_B, WORKSPACE_B, VERSION_B)).toBe(1);
    });
  });
});
