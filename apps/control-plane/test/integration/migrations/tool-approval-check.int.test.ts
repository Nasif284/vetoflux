import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { LabelSources } from "../../../src/modules/upstreams/domain/enums/label-source.enum.ts";
import { ToolFingerprintStatuses } from "../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolStatuses } from "../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams/upstreams-seed.ts";

const UPSTREAM = rowId(100);
const TOOL = rowId(400);
const NEW_TOOL = rowId(401);
const FINGERPRINT = rowId(500);
const NEW_FINGERPRINT = rowId(501);

const TRIGGER = "ctr_tools__approved_fingerprint_is_approved";
const FUNCTION = "tools_check_approved_fingerprint";
const CHECK_VIOLATION = "23514";

type Queryable = Pick<PrismaClient, "$executeRaw">;

function insertTool(
  db: Queryable,
  id: string,
  fingerprintId: string,
  approvedFingerprintId: string | null,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO tools (id, workspace_id, upstream_id, name, current_fingerprint_id,
      approved_fingerprint_id, status, label_source, first_seen_at, last_seen_at, updated_at,
      reads_private, reads_untrusted, sends_external, writes_data)
    VALUES (${id}::uuid, ${WORKSPACE_A}::uuid, ${UPSTREAM}::uuid, ${`tool_${id.slice(-3)}`},
      ${fingerprintId}::uuid, ${approvedFingerprintId}::uuid, ${ToolStatuses.HELD},
      ${LabelSources.SUGGESTED}, now(), now(), now(), false, false, false, false)`;
}

function insertFingerprint(db: Queryable, id: string, toolId: string): Promise<number> {
  return db.$executeRaw`
    INSERT INTO tool_fingerprints (id, workspace_id, tool_id, description_hash, schema_hash,
      definition, status)
    VALUES (${id}::uuid, ${WORKSPACE_A}::uuid, ${toolId}::uuid, ${Buffer.alloc(32, 1)}::bytea,
      ${Buffer.alloc(32, 2)}::bytea, '{}'::jsonb, ${ToolFingerprintStatuses.PENDING_REVIEW})`;
}

function review(db: Queryable, status: string): Promise<number> {
  return db.$executeRaw`
    UPDATE tool_fingerprints
    SET status = ${status}, reviewed_by = ${USER_A}::uuid, reviewed_at = now()
    WHERE id = ${FINGERPRINT}::uuid`;
}

function pointApproved(db: Queryable, fingerprintId: string | null): Promise<number> {
  return db.$executeRaw`
    UPDATE tools SET approved_fingerprint_id = ${fingerprintId}::uuid WHERE id = ${TOOL}::uuid`;
}

// An error raised at commit carries the SQLSTATE only in its cause, not in its message.
async function errorTextOf(work: Promise<unknown>): Promise<string> {
  const error = await rejectionOf(work);
  if (!(error instanceof Error)) {
    throw new Error("expected an Error");
  }
  const meta: unknown = "meta" in error ? error.meta : null;
  return `${error.message} ${JSON.stringify([error.cause, meta])}`;
}

describe("tool approval check: the approved definition must be an approved fingerprint", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function inA<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, work);
  }

  async function storedTools(): Promise<{ id: string; approved: string | null }[]> {
    return admin.$queryRaw<{ id: string; approved: string | null }[]>`
      SELECT id, approved_fingerprint_id AS approved FROM tools ORDER BY id`;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_A, "remote-one");
    await admin.$transaction(async (tx) => {
      await insertTool(tx, TOOL, FINGERPRINT, null);
      await insertFingerprint(tx, FINGERPRINT, TOOL);
    });
  });

  it("refuses at commit to point approved_fingerprint_id at a pending fingerprint", async () => {
    const updated: number[] = [];

    const work = inA(async (tx) => {
      updated.push(await pointApproved(tx, FINGERPRINT));
    });

    expect(await errorTextOf(work)).toContain(CHECK_VIOLATION);

    expect(updated).toEqual([1]);
    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("refuses to point approved_fingerprint_id at a rejected fingerprint", async () => {
    await inA((tx) => review(tx, ToolFingerprintStatuses.REJECTED));

    const work = inA((tx) => pointApproved(tx, FINGERPRINT));

    expect(await errorTextOf(work)).toContain(CHECK_VIOLATION);

    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("commits when the fingerprint is approved and then pointed at in one transaction", async () => {
    await inA(async (tx) => {
      await review(tx, ToolFingerprintStatuses.APPROVED);
      await pointApproved(tx, FINGERPRINT);
    });

    expect(await storedTools()).toEqual([{ id: TOOL, approved: FINGERPRINT }]);
  });

  it("commits when the tool is pointed first and the fingerprint approved later in the transaction", async () => {
    await inA(async (tx) => {
      await pointApproved(tx, FINGERPRINT);
      await review(tx, ToolFingerprintStatuses.APPROVED);
    });

    expect(await storedTools()).toEqual([{ id: TOOL, approved: FINGERPRINT }]);
  });

  it("refuses to insert a tool whose approved fingerprint is pending", async () => {
    const work = inA(async (tx) => {
      await insertTool(tx, NEW_TOOL, NEW_FINGERPRINT, NEW_FINGERPRINT);
      await insertFingerprint(tx, NEW_FINGERPRINT, NEW_TOOL);
    });

    expect(await errorTextOf(work)).toContain(CHECK_VIOLATION);

    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("accepts a null approved_fingerprint_id on insert and update", async () => {
    await inA(async (tx) => {
      await insertTool(tx, NEW_TOOL, NEW_FINGERPRINT, null);
      await insertFingerprint(tx, NEW_FINGERPRINT, NEW_TOOL);
      await pointApproved(tx, null);
    });

    expect(await storedTools()).toEqual([
      { id: TOOL, approved: null },
      { id: NEW_TOOL, approved: null },
    ]);
  });

  it("is not avoided by SET CONSTRAINTS ALL IMMEDIATE before the update", async () => {
    const work = inA(async (tx) => {
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      await pointApproved(tx, FINGERPRINT);
    });

    expect(await errorTextOf(work)).toContain(CHECK_VIOLATION);

    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("is not avoided by SET CONSTRAINTS ALL IMMEDIATE after the update", async () => {
    const work = inA(async (tx) => {
      await pointApproved(tx, FINGERPRINT);
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    });

    expect(await errorTextOf(work)).toContain(CHECK_VIOLATION);

    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("also refuses the admin login", async () => {
    expect(await errorTextOf(pointApproved(admin, FINGERPRINT))).toContain(CHECK_VIOLATION);

    expect(await storedTools()).toEqual([{ id: TOOL, approved: null }]);
  });

  it("gives neither PUBLIC nor s4_app EXECUTE on the trigger function", async () => {
    const functions = await admin.$queryRaw<{ publicCan: boolean; appCan: boolean }[]>`
      SELECT EXISTS (
          SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS a
          WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'
        ) AS "publicCan",
        has_function_privilege('s4_app', p.oid, 'EXECUTE') AS "appCan"
      FROM pg_proc AS p WHERE p.proname = ${FUNCTION}`;

    expect(functions).toEqual([{ publicCan: false, appCan: false }]);
  });

  it("is an enabled constraint trigger on tools, deferrable and initially deferred", async () => {
    const triggers = await admin.$queryRaw<Record<string, unknown>[]>`
      SELECT t.tgconstraint <> 0 AS "isConstraint", t.tgenabled::text AS enabled,
        t.tgdeferrable AS deferrable, t.tginitdeferred AS "initiallyDeferred",
        p.proname::text AS function
      FROM pg_trigger AS t JOIN pg_proc AS p ON p.oid = t.tgfoid
      WHERE t.tgname = ${TRIGGER} AND t.tgrelid = to_regclass('public.tools')`;

    expect(triggers).toEqual([
      {
        isConstraint: true,
        enabled: "O",
        deferrable: true,
        initiallyDeferred: true,
        function: FUNCTION,
      },
    ]);
  });
});
