import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { LabelSources } from "../../../src/modules/upstreams/domain/enums/label-source.enum.ts";
import { ToolFingerprintStatuses } from "../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolStatuses } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { ToolDefinition } from "../../../src/modules/upstreams/domain/value-objects/tool-definition.value-object.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

const UPSTREAM_A = rowId(100);
const UPSTREAM_A2 = rowId(101);
const UPSTREAM_B = rowId(102);
const UNKNOWN_UPSTREAM = rowId(109);
const CREDENTIAL_A = rowId(110);
const CREDENTIAL_A_OLD = rowId(111);
const CREDENTIAL_A2 = rowId(112);
const CREDENTIAL_B = rowId(113);
const TOOL_A = rowId(400);
const TOOL_A2 = rowId(401);
const TOOL_A3 = rowId(402);
const TOOL_B = rowId(403);
const TOOL_A4 = rowId(404);
const TOOL_A5 = rowId(405);
const FINGERPRINT_A = rowId(500);
const FINGERPRINT_A2 = rowId(501);
const FINGERPRINT_A3 = rowId(502);
const FINGERPRINT_B = rowId(503);
const FINGERPRINT_A4 = rowId(504);
const FINGERPRINT_A5 = rowId(505);
const MISSING_FINGERPRINT = rowId(599);

const PERMISSION_DENIED = /permission denied/i;
const RLS_REFUSED = /row-level security|42501/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const FOREIGN_KEY_VIOLATION = /foreign ?key|23503/i;
const INSUFFICIENT_PRIVILEGE = /42501|insufficient_privilege/i;
const INVALID_PARAMETER = /22023|invalid_parameter_value/i;

const MAX_DOMAIN_BYTES = 65_536;
const MAX_STORED_BYTES = 4 * 1024 * 1024;
const REVIEWED_AT = new Date("2026-01-02T00:00:00Z");

const FUNCTIONS = [
  { name: "upstreams_sealed_credential", signature: "upstreams_sealed_credential(uuid)" },
  { name: "upstreams_tool_names_missing", signature: "upstreams_tool_names_missing(uuid, text[])" },
] as const;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface IToolSeed {
  name: string;
  status: string;
  labelSource: string;
  approvedFingerprintId: string | null;
}

const VALID_TOOL: IToolSeed = {
  name: "read_file",
  status: ToolStatuses.HELD,
  labelSource: LabelSources.SUGGESTED,
  approvedFingerprintId: null,
};

interface IFingerprintSeed {
  descriptionHash: Buffer;
  schemaHash: Buffer;
  definition: string;
  status: string;
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

const VALID_FINGERPRINT: IFingerprintSeed = {
  descriptionHash: Buffer.alloc(32, 1),
  schemaHash: Buffer.alloc(32, 2),
  definition: JSON.stringify({ name: "read_file", inputSchema: { type: "object" } }),
  status: ToolFingerprintStatuses.PENDING_REVIEW,
  reviewedBy: null,
  reviewedAt: null,
};

const OTHER_SCHEMA_HASH = Buffer.alloc(32, 3);

interface IFingerprintState {
  status: string;
  reviewed_by: string | null;
  reviewed_at: Date | null;
}

interface ISealedRow {
  credential_version: number;
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrapped_dek: Uint8Array;
  kek_id: string;
}

function insertUser(db: Queryable, id: string, email: string): Promise<number> {
  return db.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at, version)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now(), 1)`;
}

function insertWorkspace(
  db: Queryable,
  id: string,
  slug: string,
  createdBy: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Test Workspace', 'active', ${createdBy}::uuid, now())`;
}

function insertUpstream(
  db: Queryable,
  id: string,
  workspaceId: string,
  name: string,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO upstreams (id, workspace_id, name, kind, base_url, transport, auth_type, status,
      updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${name}, 'mcp_remote',
      'https://mcp.example.com/v1', 'streamable_http', 'bearer', 'active', now())`;
}

function insertCredential(
  db: Queryable,
  id: string,
  workspaceId: string,
  upstreamId: string,
  version: number,
  isCurrent: boolean,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO upstream_credentials (id, workspace_id, upstream_id, credential_version,
      ciphertext, nonce, wrapped_dek, kek_id, is_current, credential_hint)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${upstreamId}::uuid, ${version}::int,
      ${Buffer.alloc(32, version)}::bytea, ${Buffer.alloc(12, version)}::bytea,
      ${Buffer.alloc(60, version)}::bytea, ${`kek-${String(version)}`}, ${isCurrent}, '1234')`;
}

function insertTool(
  db: Queryable,
  id: string,
  workspaceId: string,
  upstreamId: string,
  currentFingerprintId: string,
  overrides: Partial<IToolSeed> = {},
): Promise<number> {
  const row = { ...VALID_TOOL, ...overrides };
  return db.$executeRaw`
    INSERT INTO tools (id, workspace_id, upstream_id, name, current_fingerprint_id,
      approved_fingerprint_id, status, label_source, first_seen_at, last_seen_at, updated_at,
      reads_private, reads_untrusted, sends_external, writes_data)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${upstreamId}::uuid, ${row.name},
      ${currentFingerprintId}::uuid, ${row.approvedFingerprintId}::uuid, ${row.status},
      ${row.labelSource}, now(), now(), now(), false, false, false, false)`;
}

function insertFingerprint(
  db: Queryable,
  id: string,
  workspaceId: string,
  toolId: string,
  overrides: Partial<IFingerprintSeed> = {},
): Promise<number> {
  const row = { ...VALID_FINGERPRINT, ...overrides };
  return db.$executeRaw`
    INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
      definition, status, reviewed_by, reviewed_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${toolId}::uuid, ${row.descriptionHash}::bytea,
      ${row.schemaHash}::bytea, ${row.definition}::jsonb, ${row.status}, ${row.reviewedBy}::uuid,
      ${row.reviewedAt}::timestamptz)`;
}

const APPROVED_FINGERPRINT: Partial<IFingerprintSeed> = {
  status: ToolFingerprintStatuses.APPROVED,
  reviewedBy: USER_A,
  reviewedAt: REVIEWED_AT,
};

// The two tables reference each other, so a tool and its first fingerprint share a transaction.
async function insertToolWithFingerprint(
  db: Queryable,
  id: string,
  workspaceId: string,
  upstreamId: string,
  fingerprintId: string,
  tool: Partial<IToolSeed> = {},
  fingerprint: Partial<IFingerprintSeed> = {},
): Promise<void> {
  await insertTool(db, id, workspaceId, upstreamId, fingerprintId, tool);
  await insertFingerprint(db, fingerprintId, workspaceId, id, fingerprint);
}

async function seedTenants(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
  await insertUser(admin, USER_A, "alice@example.com");
  await insertUser(admin, USER_B, "bob@example.com");
  await insertWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
  await insertWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
  await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A, "remote-one");
  await insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A, "remote-two");
  await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B, "remote-one");
}

function review(
  db: Queryable,
  id: string,
  status: string,
  reviewedBy: string | null,
): Promise<number> {
  return db.$executeRaw`
    UPDATE tool_fingerprints
    SET status = ${status}, reviewed_by = ${reviewedBy}::uuid, reviewed_at = ${REVIEWED_AT}::timestamptz
    WHERE id = ${id}::uuid`;
}

function sealedCredential(db: Queryable, upstreamId: string): Promise<ISealedRow[]> {
  return db.$queryRaw<ISealedRow[]>`
    SELECT credential_version, ciphertext, nonce, wrapped_dek, kek_id
    FROM upstreams_sealed_credential(${upstreamId}::uuid)`;
}

async function missingNames(
  db: Queryable,
  upstreamId: string,
  names: string[],
): Promise<string[] | undefined> {
  const rows = await db.$queryRaw<{ missing: string[] }[]>`
    SELECT upstreams_tool_names_missing(${upstreamId}::uuid, ${names}::text[]) AS missing`;
  return rows[0]?.missing;
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function definitionOfList(item: unknown): Record<string, unknown> {
  const build = (count: number): Record<string, unknown> => ({
    name: "big_tool",
    inputSchema: { type: "object", enum: Array.from({ length: count }, () => item) },
  });
  const empty = byteLength(JSON.stringify(build(0)));
  const perItem = byteLength(JSON.stringify(item)) + 1;
  return build(Math.floor((MAX_DOMAIN_BYTES - empty) / perItem));
}

function definitionWithLongText(): Record<string, unknown> {
  const raw = { name: "big_tool", description: "", inputSchema: { type: "object" } };
  const padding = MAX_DOMAIN_BYTES - byteLength(JSON.stringify(raw));
  return { ...raw, description: "a".repeat(padding) };
}

// jsonb prints {"d": "..."}, which is 9 bytes plus the text.
function definitionOfStoredSize(bytes: number): string {
  return JSON.stringify({ d: "a".repeat(bytes - 9) });
}

describe("tools migration: tools, tool_fingerprints, RLS, grants and functions", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let system: PrismaClient;

  const contextA = { workspaceId: WORKSPACE_A, userId: USER_A };
  const contextB = { workspaceId: WORKSPACE_B, userId: USER_B };

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function inA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, contextA, work);
  }

  // A workspace context with no app.user_id, as a job without a signed-in person has.
  function withoutUser<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return app.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.workspace_id', ${WORKSPACE_A}, true)`;
      return work(tx);
    });
  }

  function seedTool(
    id: string,
    workspaceId: string,
    upstreamId: string,
    fingerprintId: string,
    tool: Partial<IToolSeed> = {},
    fingerprint: Partial<IFingerprintSeed> = {},
  ): Promise<void> {
    return admin.$transaction((tx) =>
      insertToolWithFingerprint(tx, id, workspaceId, upstreamId, fingerprintId, tool, fingerprint),
    );
  }

  async function seedBothWorkspaces(): Promise<void> {
    await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);
    await seedTool(TOOL_B, WORKSPACE_B, UPSTREAM_B, FINGERPRINT_B);
  }

  async function fingerprintState(id: string): Promise<IFingerprintState | undefined> {
    const rows = await admin.$queryRaw<IFingerprintState[]>`
      SELECT status, reviewed_by, reviewed_at FROM tool_fingerprints WHERE id = ${id}::uuid`;
    return rows[0];
  }

  async function toolIds(): Promise<string[]> {
    const rows = await admin.$queryRaw<{ id: string }[]>`SELECT id FROM tools ORDER BY id`;
    return rows.map((row) => row.id);
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
    system = connect(requireUrl(urls, "s4_system"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedTenants(admin);
  });

  it("enables and forces RLS on tools and tool_fingerprints", async () => {
    const tables = await admin.$queryRaw<{ name: string; enabled: boolean; forced: boolean }[]>`
      SELECT relname::text AS name, relrowsecurity AS enabled, relforcerowsecurity AS forced
      FROM pg_class
      WHERE oid IN (to_regclass('public.tools'), to_regclass('public.tool_fingerprints'))
      ORDER BY relname`;

    expect(tables).toEqual([
      { name: "tool_fingerprints", enabled: true, forced: true },
      { name: "tools", enabled: true, forced: true },
    ]);
  });

  it.each(["reads_private", "reads_untrusted", "sends_external", "writes_data"])(
    "has no default for %s, so a tool cannot be stored as safe by accident",
    async (column) => {
      const rows = await admin.$queryRaw<{ value: string | null }[]>`
        SELECT column_default AS value FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tools' AND column_name = ${column}`;

      expect(rows).toEqual([{ value: null }]);
    },
  );

  it("a reviewed fingerprint cannot be updated again, and reviewed_by must equal app.user_id", async () => {
    await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);
    await insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
      schemaHash: OTHER_SCHEMA_HASH,
    });
    const { APPROVED, REJECTED, PENDING_REVIEW } = ToolFingerprintStatuses;

    for (const reviewedBy of [USER_B, null]) {
      await expect(inA((tx) => review(tx, FINGERPRINT_A, APPROVED, reviewedBy))).rejects.toThrow(
        RLS_REFUSED,
      );
    }
    await expect(withoutUser((tx) => review(tx, FINGERPRINT_A, APPROVED, USER_A))).rejects.toThrow(
      RLS_REFUSED,
    );
    await expect(inA((tx) => review(tx, FINGERPRINT_A, PENDING_REVIEW, USER_A))).rejects.toThrow(
      RLS_REFUSED,
    );
    expect((await fingerprintState(FINGERPRINT_A))?.status).toBe(PENDING_REVIEW);

    expect(await inA((tx) => review(tx, FINGERPRINT_A, APPROVED, USER_A))).toBe(1);
    expect(await inA((tx) => review(tx, FINGERPRINT_A2, REJECTED, USER_A))).toBe(1);
    for (const id of [FINGERPRINT_A, FINGERPRINT_A2]) {
      for (const status of [APPROVED, REJECTED, PENDING_REVIEW]) {
        expect(await inA((tx) => review(tx, id, status, USER_A))).toBe(0);
      }
    }

    const reviewed = { reviewed_by: USER_A, reviewed_at: REVIEWED_AT };
    expect(await fingerprintState(FINGERPRINT_A)).toEqual({ status: APPROVED, ...reviewed });
    expect(await fingerprintState(FINGERPRINT_A2)).toEqual({ status: REJECTED, ...reviewed });
  });

  it("a review in another workspace's context affects 0 rows", async () => {
    await seedBothWorkspaces();

    const updated = await inA((tx) =>
      review(tx, FINGERPRINT_B, ToolFingerprintStatuses.APPROVED, USER_A),
    );

    expect(updated).toBe(0);
    expect((await fingerprintState(FINGERPRINT_B))?.status).toBe(
      ToolFingerprintStatuses.PENDING_REVIEW,
    );
  });

  describe("s4_app cannot DELETE tools or tool_fingerprints, nor UPDATE a fingerprint's hashes or definition", () => {
    const refused: readonly { label: string; run: (db: Queryable) => Promise<number> }[] = [
      { label: "DELETE tools", run: (db) => db.$executeRaw`DELETE FROM tools` },
      {
        label: "DELETE tool_fingerprints",
        run: (db) => db.$executeRaw`DELETE FROM tool_fingerprints`,
      },
      {
        label: "tools.id",
        run: (db) => db.$executeRaw`UPDATE tools SET id = ${TOOL_A2}::uuid`,
      },
      {
        label: "tools.workspace_id",
        run: (db) => db.$executeRaw`UPDATE tools SET workspace_id = ${WORKSPACE_B}::uuid`,
      },
      {
        label: "tools.upstream_id",
        run: (db) => db.$executeRaw`UPDATE tools SET upstream_id = ${UPSTREAM_A2}::uuid`,
      },
      { label: "tools.name", run: (db) => db.$executeRaw`UPDATE tools SET name = 'renamed'` },
      {
        label: "tools.first_seen_at",
        run: (db) => db.$executeRaw`UPDATE tools SET first_seen_at = now()`,
      },
      {
        label: "tools.created_at",
        run: (db) => db.$executeRaw`UPDATE tools SET created_at = now()`,
      },
      {
        label: "tool_fingerprints.id",
        run: (db) => db.$executeRaw`UPDATE tool_fingerprints SET id = ${FINGERPRINT_A2}::uuid`,
      },
      {
        label: "tool_fingerprints.workspace_id",
        run: (db) =>
          db.$executeRaw`UPDATE tool_fingerprints SET workspace_id = ${WORKSPACE_B}::uuid`,
      },
      {
        label: "tool_fingerprints.tool_id",
        run: (db) => db.$executeRaw`UPDATE tool_fingerprints SET tool_id = ${TOOL_A2}::uuid`,
      },
      {
        label: "tool_fingerprints.description_hash",
        run: (db) =>
          db.$executeRaw`UPDATE tool_fingerprints SET description_hash = ${Buffer.alloc(32, 9)}::bytea`,
      },
      {
        label: "tool_fingerprints.schema_hash",
        run: (db) =>
          db.$executeRaw`UPDATE tool_fingerprints SET schema_hash = ${Buffer.alloc(32, 9)}::bytea`,
      },
      {
        label: "tool_fingerprints.definition",
        run: (db) => db.$executeRaw`UPDATE tool_fingerprints SET definition = '{}'::jsonb`,
      },
      {
        label: "tool_fingerprints.scan_findings",
        run: (db) => db.$executeRaw`UPDATE tool_fingerprints SET scan_findings = '[]'::jsonb`,
      },
      {
        label: "tool_fingerprints.created_at",
        run: (db) => db.$executeRaw`UPDATE tool_fingerprints SET created_at = now()`,
      },
    ];

    it.each(refused)("$label is refused", async ({ run }) => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

      await expect(inA(run)).rejects.toThrow(PERMISSION_DENIED);
    });

    it("every other tools column may be updated", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A, {}, APPROVED_FINGERPRINT);

      const updated = await inA(
        (tx) => tx.$executeRaw`
          UPDATE tools
          SET title = 'Read a file', current_fingerprint_id = ${FINGERPRINT_A}::uuid,
            approved_fingerprint_id = ${FINGERPRINT_A}::uuid, status = ${ToolStatuses.ACTIVE},
            reads_private = true, reads_untrusted = true, sends_external = true,
            writes_data = true, can_receive_pii = true,
            label_source = ${LabelSources.CONFIRMED}, last_seen_at = now(), archived_at = now(),
            updated_at = now(), version = version + 1
          WHERE id = ${TOOL_A}::uuid`,
      );

      expect(updated).toBe(1);
    });
  });

  it("a new tool has every label false and version 1", async () => {
    await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

    const rows = await admin.$queryRaw<Record<string, unknown>[]>`
      SELECT reads_private, reads_untrusted, sends_external, writes_data, can_receive_pii, version
      FROM tools`;

    expect(rows).toEqual([
      {
        reads_private: false,
        reads_untrusted: false,
        sends_external: false,
        writes_data: false,
        can_receive_pii: false,
        version: 1,
      },
    ]);
  });

  describe("s4_app cannot insert a fingerprint that is already approved or rejected", () => {
    it.each([
      { status: ToolFingerprintStatuses.APPROVED, reviewedBy: USER_A },
      { status: ToolFingerprintStatuses.APPROVED, reviewedBy: null },
      { status: ToolFingerprintStatuses.REJECTED, reviewedBy: USER_A },
      { status: ToolFingerprintStatuses.REJECTED, reviewedBy: null },
    ])("$status with reviewed_by $reviewedBy", async ({ status, reviewedBy }) => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

      await expect(
        inA((tx) =>
          insertFingerprint(tx, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
            schemaHash: OTHER_SCHEMA_HASH,
            status,
            reviewedBy,
            reviewedAt: REVIEWED_AT,
          }),
        ),
      ).rejects.toThrow(RLS_REFUSED);
      expect(await fingerprintState(FINGERPRINT_A2)).toBeUndefined();
    });

    it("a pending one is accepted", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

      const inserted = await inA((tx) =>
        insertFingerprint(tx, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
          schemaHash: OTHER_SCHEMA_HASH,
        }),
      );

      expect(inserted).toBe(1);
    });
  });

  describe("upstream credentials", () => {
    beforeEach(async () => {
      await insertCredential(admin, CREDENTIAL_A_OLD, WORKSPACE_A, UPSTREAM_A, 1, false);
      await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A, 2, true);
      await insertCredential(admin, CREDENTIAL_A2, WORKSPACE_A, UPSTREAM_A2, 3, true);
      await insertCredential(admin, CREDENTIAL_B, WORKSPACE_B, UPSTREAM_B, 4, true);
      await admin.$executeRaw`
        UPDATE upstreams SET archived_at = now() WHERE id = ${UPSTREAM_A2}::uuid`;
    });

    it("upstreams_sealed_credential returns only the current credential of a non-archived upstream in the context workspace and raises without context", async () => {
      const rows = await inA((tx) => sealedCredential(tx, UPSTREAM_A));

      expect(
        rows.map((row) => ({
          version: row.credential_version,
          ciphertext: Buffer.from(row.ciphertext),
          nonce: Buffer.from(row.nonce),
          wrappedDek: Buffer.from(row.wrapped_dek),
          kekId: row.kek_id,
        })),
      ).toEqual([
        {
          version: 2,
          ciphertext: Buffer.alloc(32, 2),
          nonce: Buffer.alloc(12, 2),
          wrappedDek: Buffer.alloc(60, 2),
          kekId: "kek-2",
        },
      ]);
      for (const upstreamId of [UPSTREAM_A2, UPSTREAM_B, UNKNOWN_UPSTREAM]) {
        expect(await inA((tx) => sealedCredential(tx, upstreamId))).toEqual([]);
      }
      const ofB = await withWorkspace(app, contextB, (tx) => sealedCredential(tx, UPSTREAM_B));
      expect(ofB.map((row) => row.credential_version)).toEqual([4]);
      await expect(sealedCredential(app, UPSTREAM_A)).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
      await expect(withUser(app, USER_A, (tx) => sealedCredential(tx, UPSTREAM_A))).rejects.toThrow(
        INSUFFICIENT_PRIVILEGE,
      );
    });

    it("s4_app still cannot SELECT ciphertext, nonce or wrapped_dek", async () => {
      // The function works, so the refusals below show the columns themselves stayed closed.
      expect(await inA((tx) => sealedCredential(tx, UPSTREAM_A))).toHaveLength(1);

      await expect(
        inA((tx) => tx.$queryRaw`SELECT ciphertext FROM upstream_credentials`),
      ).rejects.toThrow(PERMISSION_DENIED);
      await expect(
        inA((tx) => tx.$queryRaw`SELECT nonce FROM upstream_credentials`),
      ).rejects.toThrow(PERMISSION_DENIED);
      await expect(
        inA((tx) => tx.$queryRaw`SELECT wrapped_dek FROM upstream_credentials`),
      ).rejects.toThrow(PERMISSION_DENIED);
    });
  });

  it("workspace A sees no tools or fingerprints of workspace B, and cannot insert into B", async () => {
    await seedBothWorkspaces();

    const tools = await inA((tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM tools`);
    const fingerprints = await inA(
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM tool_fingerprints`,
    );
    const updated = await inA(
      (tx) => tx.$executeRaw`UPDATE tools SET title = 'taken over' WHERE id = ${TOOL_B}::uuid`,
    );

    expect(tools).toEqual([{ id: TOOL_A }]);
    expect(fingerprints).toEqual([{ id: FINGERPRINT_A }]);
    expect(updated).toBe(0);
    await expect(
      inA((tx) =>
        insertTool(tx, TOOL_A2, WORKSPACE_B, UPSTREAM_B, FINGERPRINT_A2, { name: "intruder" }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      inA((tx) =>
        insertFingerprint(tx, FINGERPRINT_A2, WORKSPACE_B, TOOL_B, {
          schemaHash: OTHER_SCHEMA_HASH,
        }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    expect(await toolIds()).toEqual([TOOL_A, TOOL_B]);
  });

  it("without app.workspace_id the tool tables show and accept nothing", async () => {
    await seedBothWorkspaces();

    for (const read of [
      () => app.$queryRaw<{ id: string }[]>`SELECT id FROM tools`,
      () => app.$queryRaw<{ id: string }[]>`SELECT id FROM tool_fingerprints`,
      () => withUser(app, USER_A, (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM tools`),
      () =>
        withUser(
          app,
          USER_A,
          (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM tool_fingerprints`,
        ),
    ]) {
      expect(await read()).toEqual([]);
    }
    await expect(
      withUser(app, USER_A, (tx) =>
        insertTool(tx, TOOL_A2, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A2, { name: "intruder" }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      withUser(app, USER_A, (tx) =>
        insertFingerprint(tx, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
          schemaHash: OTHER_SCHEMA_HASH,
        }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
  });

  describe("CHECKs refuse bad tool and fingerprint rows", () => {
    const badTools: readonly [string, Partial<IToolSeed>][] = [
      ["an empty name", { name: "" }],
      ["a 129-character name", { name: "a".repeat(129) }],
      ["a name with a space", { name: "read file" }],
      ["a name with a newline at the end", { name: "read_file\n" }],
      ["a name with a colon", { name: "read:file" }],
      ["an unknown status", { status: "deleted" }],
      ["an unknown label_source", { labelSource: "guessed" }],
      ["active without an approved fingerprint", { status: ToolStatuses.ACTIVE }],
    ];

    it.each(badTools)("refuses %s", async (_label, tool) => {
      await expect(seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A, tool)).rejects.toThrow(
        CHECK_VIOLATION,
      );
    });

    it("refuses active when approved_fingerprint_id differs from current_fingerprint_id", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);
      await insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
        schemaHash: OTHER_SCHEMA_HASH,
      });

      await expect(
        inA(
          (tx) => tx.$executeRaw`
            UPDATE tools
            SET status = ${ToolStatuses.ACTIVE}, approved_fingerprint_id = ${FINGERPRINT_A2}::uuid
            WHERE id = ${TOOL_A}::uuid`,
        ),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it.each([ToolStatuses.HELD, ToolStatuses.DISABLED])(
      "accepts a %s tool with no approved fingerprint",
      async (status) => {
        await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A, { status });
      },
    );

    it("accepts an active tool whose approved fingerprint is the current one, and a 128-character name", async () => {
      await seedTool(
        TOOL_A,
        WORKSPACE_A,
        UPSTREAM_A,
        FINGERPRINT_A,
        {
          name: "a".repeat(128),
          status: ToolStatuses.ACTIVE,
          approvedFingerprintId: FINGERPRINT_A,
        },
        APPROVED_FINGERPRINT,
      );

      expect(await toolIds()).toEqual([TOOL_A]);
    });

    it("accepts every character of the name pattern", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A, { name: "Ab9_./-" });

      expect(await toolIds()).toEqual([TOOL_A]);
    });

    const { APPROVED, REJECTED, PENDING_REVIEW } = ToolFingerprintStatuses;
    const badFingerprints: readonly [string, Partial<IFingerprintSeed>][] = [
      ["a 31-byte description_hash", { descriptionHash: Buffer.alloc(31, 1) }],
      ["a 33-byte description_hash", { descriptionHash: Buffer.alloc(33, 1) }],
      ["a 31-byte schema_hash", { schemaHash: Buffer.alloc(31, 3) }],
      ["a 33-byte schema_hash", { schemaHash: Buffer.alloc(33, 3) }],
      ["an unknown status", { status: "skipped", reviewedAt: REVIEWED_AT }],
      ["approved without reviewed_at", { status: APPROVED, reviewedBy: USER_A }],
      ["rejected without reviewed_at", { status: REJECTED, reviewedBy: USER_A }],
      ["pending_review with reviewed_at", { status: PENDING_REVIEW, reviewedAt: REVIEWED_AT }],
      ["pending_review with reviewed_by", { status: PENDING_REVIEW, reviewedBy: USER_A }],
      ["a definition over 4 MiB", { definition: definitionOfStoredSize(MAX_STORED_BYTES + 1) }],
    ];

    it.each(badFingerprints)("refuses %s", async (_label, fingerprint) => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

      await expect(
        insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
          schemaHash: OTHER_SCHEMA_HASH,
          ...fingerprint,
        }),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it("accepts a definition of exactly 4 MiB", async () => {
      await seedTool(
        TOOL_A,
        WORKSPACE_A,
        UPSTREAM_A,
        FINGERPRINT_A,
        {},
        {
          definition: definitionOfStoredSize(MAX_STORED_BYTES),
        },
      );

      const rows = await admin.$queryRaw<{ size: number }[]>`
        SELECT octet_length(definition::text) AS size FROM tool_fingerprints`;
      expect(rows).toEqual([{ size: MAX_STORED_BYTES }]);
    });
  });

  describe("stores every definition the domain accepts", () => {
    it.each([
      { label: "one long text", raw: definitionWithLongText() },
      { label: "5e-324 numbers, the widest jsonb expansion", raw: definitionOfList(5e-324) },
      { label: "nested commas", raw: definitionOfList([[0, 0], [0, 0], {}]) },
    ])("$label", async ({ raw }) => {
      const definition = JSON.stringify(ToolDefinition.create(raw));
      expect(byteLength(definition)).toBeGreaterThan(MAX_DOMAIN_BYTES - 100);
      expect(byteLength(definition)).toBeLessThanOrEqual(MAX_DOMAIN_BYTES);

      await inA((tx) =>
        insertToolWithFingerprint(
          tx,
          TOOL_A,
          WORKSPACE_A,
          UPSTREAM_A,
          FINGERPRINT_A,
          {},
          { definition },
        ),
      );

      expect(await toolIds()).toEqual([TOOL_A]);
    });
  });

  describe("deferred FKs: a tool and its first fingerprint insert in one transaction; a dangling current_fingerprint_id fails at commit", () => {
    it("s4_app inserts the pair in one transaction", async () => {
      await inA((tx) =>
        insertToolWithFingerprint(tx, TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A),
      );

      expect(await toolIds()).toEqual([TOOL_A]);
    });

    it("a dangling current_fingerprint_id is refused at commit, not at the insert", async () => {
      const inserted: number[] = [];

      await expect(
        inA(async (tx) => {
          inserted.push(await insertTool(tx, TOOL_A, WORKSPACE_A, UPSTREAM_A, MISSING_FINGERPRINT));
        }),
      ).rejects.toThrow(FOREIGN_KEY_VIOLATION);

      expect(inserted).toEqual([1]);
      expect(await toolIds()).toEqual([]);
    });

    const foreignFingerprints: readonly {
      owner: string;
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        owner: "another tool of the workspace",
        column: "current_fingerprint_id",
        run: (db) =>
          db.$executeRaw`
            UPDATE tools SET current_fingerprint_id = ${FINGERPRINT_A2}::uuid
            WHERE id = ${TOOL_A}::uuid`,
      },
      {
        owner: "another tool of the workspace",
        column: "approved_fingerprint_id",
        run: (db) =>
          db.$executeRaw`
            UPDATE tools SET approved_fingerprint_id = ${FINGERPRINT_A2}::uuid
            WHERE id = ${TOOL_A}::uuid`,
      },
      {
        owner: "a tool of another workspace",
        column: "current_fingerprint_id",
        run: (db) =>
          db.$executeRaw`
            UPDATE tools SET current_fingerprint_id = ${FINGERPRINT_B}::uuid
            WHERE id = ${TOOL_A}::uuid`,
      },
      {
        owner: "a tool of another workspace",
        column: "approved_fingerprint_id",
        run: (db) =>
          db.$executeRaw`
            UPDATE tools SET approved_fingerprint_id = ${FINGERPRINT_B}::uuid
            WHERE id = ${TOOL_A}::uuid`,
      },
    ];

    it.each(foreignFingerprints)(
      "a fingerprint of $owner is refused as $column",
      async ({ run }) => {
        await seedBothWorkspaces();
        await seedTool(TOOL_A2, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A2, { name: "write_file" });

        await expect(inA(run)).rejects.toThrow(FOREIGN_KEY_VIOLATION);
      },
    );

    it("a tool whose upstream is in another workspace is refused", async () => {
      await expect(seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_B, FINGERPRINT_A)).rejects.toThrow(
        FOREIGN_KEY_VIOLATION,
      );
    });

    it("a fingerprint whose tool is in another workspace is refused", async () => {
      await seedBothWorkspaces();

      await expect(
        insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_B, {
          schemaHash: OTHER_SCHEMA_HASH,
        }),
      ).rejects.toThrow(FOREIGN_KEY_VIOLATION);
    });
  });

  describe("uniqueness", () => {
    it("a tool name is taken on its upstream even when archived, and free on another upstream", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);
      await admin.$executeRaw`UPDATE tools SET archived_at = now()`;

      await expect(seedTool(TOOL_A2, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A2)).rejects.toThrow(
        UNIQUE_VIOLATION,
      );
      await seedTool(TOOL_A3, WORKSPACE_A, UPSTREAM_A2, FINGERPRINT_A3);

      expect(await toolIds()).toEqual([TOOL_A, TOOL_A3]);
    });

    it("a pair of hashes is stored once per tool, and may repeat for another tool", async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);

      await expect(insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_A)).rejects.toThrow(
        UNIQUE_VIOLATION,
      );
      await insertFingerprint(admin, FINGERPRINT_A2, WORKSPACE_A, TOOL_A, {
        schemaHash: OTHER_SCHEMA_HASH,
      });
      await seedTool(TOOL_A2, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A3, { name: "write_file" });
    });
  });

  it("keeps a reviewed fingerprint with a null reviewed_by when its reviewer is deleted", async () => {
    await insertUser(admin, USER_C, "carol@example.com");
    await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A);
    await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_C }, (tx) =>
      review(tx, FINGERPRINT_A, ToolFingerprintStatuses.APPROVED, USER_C),
    );

    await admin.$executeRaw`DELETE FROM users WHERE id = ${USER_C}::uuid`;

    expect(await fingerprintState(FINGERPRINT_A)).toEqual({
      status: ToolFingerprintStatuses.APPROVED,
      reviewed_by: null,
      reviewed_at: REVIEWED_AT,
    });
  });

  describe("upstreams_tool_names_missing", () => {
    beforeEach(async () => {
      await seedTool(TOOL_A, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A, { name: "held_tool" });
      await seedTool(TOOL_A2, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A2, {
        name: "disabled_tool",
        status: ToolStatuses.DISABLED,
      });
      await seedTool(
        TOOL_A3,
        WORKSPACE_A,
        UPSTREAM_A,
        FINGERPRINT_A3,
        { name: "active_tool", status: ToolStatuses.ACTIVE, approvedFingerprintId: FINGERPRINT_A3 },
        APPROVED_FINGERPRINT,
      );
      await seedTool(TOOL_A4, WORKSPACE_A, UPSTREAM_A, FINGERPRINT_A4, { name: "archived_tool" });
      await seedTool(TOOL_A5, WORKSPACE_A, UPSTREAM_A2, FINGERPRINT_A5, { name: "other_tool" });
      await seedTool(TOOL_B, WORKSPACE_B, UPSTREAM_B, FINGERPRINT_B, { name: "b_tool" });
      await admin.$executeRaw`UPDATE tools SET archived_at = now() WHERE id = ${TOOL_A4}::uuid`;
    });

    it("returns an empty list when every name is present, held and disabled ones included", async () => {
      const names = ["held_tool", "disabled_tool", "active_tool"];

      expect(await inA((tx) => missingNames(tx, UPSTREAM_A, names))).toEqual([]);
      expect(await inA((tx) => missingNames(tx, UPSTREAM_A, []))).toEqual([]);
    });

    it("returns unknown, archived and other-upstream names in input order", async () => {
      const names = ["zeta", "held_tool", "archived_tool", "other_tool", "alpha", "b_tool"];

      const missing = await inA((tx) => missingNames(tx, UPSTREAM_A, names));

      expect(missing).toEqual(["zeta", "archived_tool", "other_tool", "alpha", "b_tool"]);
    });

    it("returns every name for an unknown or another workspace's upstream", async () => {
      expect(await inA((tx) => missingNames(tx, UNKNOWN_UPSTREAM, ["held_tool"]))).toEqual([
        "held_tool",
      ]);
      expect(await inA((tx) => missingNames(tx, UPSTREAM_B, ["b_tool"]))).toEqual(["b_tool"]);
      expect(
        await withWorkspace(app, contextB, (tx) => missingNames(tx, UPSTREAM_B, ["b_tool"])),
      ).toEqual([]);
    });

    it("reports a NULL element as missing", async () => {
      const rows = await inA(
        (tx) => tx.$queryRaw<{ missing: (string | null)[] }[]>`
          SELECT upstreams_tool_names_missing(${UPSTREAM_A}::uuid,
            ARRAY['held_tool', NULL]::text[]) AS missing`,
      );

      expect(rows).toEqual([{ missing: [null] }]);
    });

    it("raises for NULL p_names, so it never reads as nothing missing", async () => {
      await expect(
        inA(
          (tx) => tx.$queryRaw`
            SELECT upstreams_tool_names_missing(${UPSTREAM_A}::uuid, NULL::text[]) AS missing`,
        ),
      ).rejects.toThrow(INVALID_PARAMETER);
    });

    it("raises without app.workspace_id", async () => {
      await expect(missingNames(app, UPSTREAM_A, ["held_tool"])).rejects.toThrow(
        INSUFFICIENT_PRIVILEGE,
      );
      await expect(
        withUser(app, USER_A, (tx) => missingNames(tx, UPSTREAM_A, ["held_tool"])),
      ).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
    });
  });

  it("s4_system can read neither table nor execute either function", async () => {
    await expect(system.$queryRaw`SELECT id FROM tools`).rejects.toThrow(PERMISSION_DENIED);
    await expect(system.$queryRaw`SELECT id FROM tool_fingerprints`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(
      withWorkspace(system, contextA, (tx) => sealedCredential(tx, UPSTREAM_A)),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(system, contextA, (tx) => missingNames(tx, UPSTREAM_A, ["read_file"])),
    ).rejects.toThrow(PERMISSION_DENIED);
  });

  it.each(FUNCTIONS)(
    "the new functions are not executable by PUBLIC: $name is for s4_app only",
    async ({ name, signature }) => {
      const publicGrants = await admin.$queryRaw<{ grantee: number }[]>`
        SELECT a.grantee::int AS grantee
        FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.proname = ${name} AND a.privilege_type = 'EXECUTE' AND a.grantee = 0`;
      const grantees = await admin.$queryRaw<{ name: string }[]>`
        SELECT r.rolname::text AS name
        FROM pg_proc p
          CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          JOIN pg_roles r ON r.oid = a.grantee
        WHERE p.proname = ${name} AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner`;

      expect(publicGrants).toEqual([]);
      expect(grantees).toEqual([{ name: "s4_app" }]);
      const appCanExecute = await admin.$queryRaw<{ ok: boolean }[]>`
        SELECT has_function_privilege('s4_app', ${signature}::text, 'EXECUTE') AS ok`;
      expect(appCanExecute).toEqual([{ ok: true }]);
    },
  );

  it.each([
    { name: "upstreams_sealed_credential", isDefiner: true },
    { name: "upstreams_tool_names_missing", isDefiner: false },
  ])(
    "$name has SECURITY DEFINER = $isDefiner and a search_path that ends in pg_temp",
    async ({ name, isDefiner }) => {
      const rows = await admin.$queryRaw<{ definer: boolean; config: string[] | null }[]>`
        SELECT prosecdef AS definer, proconfig AS config FROM pg_proc WHERE proname = ${name}`;

      expect(rows).toHaveLength(1);
      expect(rows[0]?.definer).toBe(isDefiner);
      const searchPath = (rows[0]?.config ?? []).find((entry) => entry.startsWith("search_path="));
      // Security: pg_temp last, so a caller's temporary table can never shadow a real one.
      expect(searchPath).toMatch(/pg_temp"?$/);
    },
  );
});
