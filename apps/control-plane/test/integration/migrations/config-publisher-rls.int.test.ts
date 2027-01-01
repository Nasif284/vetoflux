import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import {
  PublicationStatuses,
  type PublicationStatus,
} from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { ConfigPublicationReasons } from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { seedAdminAgent, seedAdminGrant, seedAdminKey } from "../agents/agents-seed.ts";
import { seedVersion, versionId } from "../policies/policies-seed.ts";
import { fingerprintId, seedAdminTool, toolId } from "../upstreams/tools-seed.ts";
import {
  requireUrl,
  rowId,
  seedAdminCredential,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../upstreams/upstreams-seed.ts";

const PERMISSION_DENIED = /permission denied/i;
const RLS_VIOLATION = /row-level security/i;
const INSUFFICIENT_PRIVILEGE = /42501|insufficient_privilege/i;
const INVALID_PARAMETER = /22023|invalid_parameter_value/i;

const FUNCTION_NAME = "config_request_publication_for";
const SIGNATURE = "config_request_publication_for(uuid, text, bigint)";

const TENANTS = [
  { workspaceId: WORKSPACE_A, n: 1 },
  { workspaceId: WORKSPACE_B, n: 2 },
] as const;

const CONFIG_TABLES = [
  "workspaces",
  "agents",
  "agent_keys",
  "agent_grants",
  "upstreams",
  "upstream_credentials",
  "tools",
  "tool_fingerprints",
  "policy_versions",
] as const;

// The exact columns a bundle needs: a new column stays unreadable until somebody adds it here.
const READABLE_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  workspaces: [
    "id",
    "status",
    "time_zone",
    "active_policy_version_id",
    "config_version",
    "fail_mode_write_tools",
    "fail_mode_read_tools",
    "daily_budget_micros",
    "restore_llm_replies",
  ],
  agents: [
    "id",
    "workspace_id",
    "name",
    "environment",
    "status",
    "daily_budget_micros",
    "session_budget_micros",
    "max_identical_calls",
    "loop_window_seconds",
    "max_calls_per_minute",
    "max_calls_per_day",
    "archived_at",
  ],
  agent_keys: ["id", "workspace_id", "agent_id", "mode", "key_hash", "expires_at", "revoked_at"],
  agent_grants: [
    "workspace_id",
    "agent_id",
    "upstream_id",
    "tool_scope",
    "allowed_tool_names",
    "allowed_models",
    "max_output_tokens",
  ],
  upstreams: [
    "id",
    "workspace_id",
    "name",
    "kind",
    "provider",
    "base_url",
    "transport",
    "auth_type",
    "auth_header_name",
    "status",
    "archived_at",
  ],
  upstream_credentials: [
    "workspace_id",
    "upstream_id",
    "credential_version",
    "ciphertext",
    "nonce",
    "wrapped_dek",
    "kek_id",
    "is_current",
  ],
  tools: [
    "id",
    "workspace_id",
    "upstream_id",
    "name",
    "approved_fingerprint_id",
    "status",
    "reads_private",
    "reads_untrusted",
    "sends_external",
    "writes_data",
    "can_receive_pii",
    "archived_at",
  ],
  tool_fingerprints: ["id", "workspace_id", "tool_id", "description_hash", "schema_hash"],
  config_publications: ["id", "workspace_id", "config_version", "redis_status", "created_at"],
  policy_versions: ["id", "workspace_id", "compiled_bundle", "bundle_hash"],
};

const UPDATABLE_COLUMNS = ["bundle_hash", "error", "published_at", "redis_status"];

function insertPublication(
  db: TransactionClient,
  n: number,
  workspaceId: string,
  status: PublicationStatus,
): Promise<number> {
  const hash = status === PublicationStatuses.WRITTEN ? Buffer.alloc(32, 1) : null;
  return db.$executeRaw`
    INSERT INTO config_publications (id, workspace_id, config_version, reason, redis_status,
                                     bundle_hash)
    VALUES (${rowId(300 + n)}::uuid, ${workspaceId}::uuid, ${n}::bigint,
            ${ConfigPublicationReasons.AGENT_CHANGED}, ${status}, ${hash}::bytea)`;
}

function workspaceColumn(table: string): string {
  return table === "workspaces" ? "id" : "workspace_id";
}

async function workspaceIds(db: TransactionClient, table: string): Promise<string[]> {
  // Security: the names come from this file's constants, never from input.
  const rows = await db.$queryRawUnsafe<{ id: string }[]>(
    `SELECT DISTINCT ${workspaceColumn(table)}::text AS id FROM ${table} ORDER BY 1`,
  );
  return rows.map((row) => row.id);
}

describe("config_publisher migration: the s4_publisher login", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let publisher: PrismaClient;

  function connect(url: string): PrismaClient {
    const client = createPrismaClient(url);
    clients.push(client);
    return client;
  }

  function inWorkspace<T>(
    workspaceId: string,
    work: (tx: TransactionClient) => Promise<T>,
    db: PrismaClient = publisher,
  ): Promise<T> {
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.workspace_id', ${workspaceId}, true)`;
      return work(tx);
    });
  }

  async function columnsWith(privilege: "SELECT" | "UPDATE", table: string): Promise<string[]> {
    const rows = await admin.$queryRaw<{ name: string }[]>`
      SELECT a.attname::text AS name
      FROM pg_attribute AS a
      WHERE a.attrelid = ${table}::text::regclass AND a.attnum > 0 AND NOT a.attisdropped
        AND has_column_privilege('s4_publisher', a.attrelid, a.attnum, ${privilege}::text)`;
    return rows.map((row) => row.name).sort();
  }

  function publicationRows(): Promise<unknown[]> {
    return admin.$queryRaw<unknown[]>`
      SELECT workspace_id::text, config_version, reason, redis_status, error, bundle_hash,
             published_by::text, published_at
      FROM config_publications ORDER BY workspace_id, config_version`;
  }

  async function configVersion(workspaceId: string): Promise<bigint | undefined> {
    const rows = await admin.$queryRaw<{ config_version: bigint }[]>`
      SELECT config_version FROM workspaces WHERE id = ${workspaceId}::uuid`;
    return rows[0]?.config_version;
  }

  function requestFor(
    db: TransactionClient,
    workspaceId: string | null,
    reason: string | null,
    above: bigint | null = 0n,
  ) {
    return db.$queryRaw<{ version: bigint }[]>`
      SELECT config_request_publication_for(
        ${workspaceId}::uuid, ${reason}::text, ${above}::bigint) AS version`;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
    publisher = connect(requireUrl(urls, "s4_publisher"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    for (const { workspaceId, n } of TENANTS) {
      const agentId = rowId(200 + n);
      const upstreamId = rowId(100 + n);
      await seedAdminAgent(admin, agentId, workspaceId, "support-bot");
      await seedAdminKey(admin, { id: rowId(210 + n), workspaceId, agentId, hashByte: n });
      await seedAdminUpstream(admin, upstreamId, workspaceId, "github-mcp");
      await seedAdminGrant(admin, { id: rowId(220 + n), workspaceId, agentId, upstreamId });
      await seedAdminCredential(admin, {
        id: rowId(230 + n),
        workspaceId,
        upstreamId,
        version: 1,
        isCurrent: true,
      });
      await seedAdminTool(admin, {
        id: toolId(n),
        workspaceId,
        upstreamId,
        fingerprintId: fingerprintId(n),
      });
      await seedVersion(admin, {
        workspaceId,
        id: versionId(240 + n),
        versionNo: 1,
        status: PolicyStatuses.PUBLISHED,
      });
    }
  });

  describe("reads", () => {
    it.each(CONFIG_TABLES)("s4_publisher reads only the context workspace in %s", async (table) => {
      // The control: both workspaces have rows, so a single answer is the policy's work.
      expect(await workspaceIds(admin, table)).toEqual([WORKSPACE_A, WORKSPACE_B]);

      const seenFromA = await inWorkspace(WORKSPACE_A, (tx) => workspaceIds(tx, table));
      const seenFromB = await inWorkspace(WORKSPACE_B, (tx) => workspaceIds(tx, table));

      expect(seenFromA).toEqual([WORKSPACE_A]);
      expect(seenFromB).toEqual([WORKSPACE_B]);
    });

    it.each(CONFIG_TABLES)("s4_publisher reads nothing in %s without a context", async (table) => {
      expect(await workspaceIds(publisher, table)).toEqual([]);
    });

    it.each(Object.entries(READABLE_COLUMNS))(
      "s4_publisher can select exactly the bundle's columns of %s",
      async (table, columns) => {
        expect(await columnsWith("SELECT", table)).toEqual([...columns].sort());
      },
    );

    it.each([
      "SELECT definition FROM tool_fingerprints",
      "SELECT credential_hint FROM upstream_credentials",
      "SELECT description FROM agents",
      "SELECT id FROM users",
      "SELECT id FROM memberships",
      "SELECT id FROM invites",
      "SELECT id FROM outbox_events",
      "SELECT id FROM email_outbox",
      "SELECT change_note FROM policy_versions",
      "SELECT expression FROM policy_rules",
      "SELECT id FROM policy_rules",
    ])("s4_publisher is refused: %s", async (sql) => {
      await expect(inWorkspace(WORKSPACE_A, (tx) => tx.$queryRawUnsafe(sql))).rejects.toThrow(
        PERMISSION_DENIED,
      );
    });

    it("s4_publisher reads exactly the bundle's columns and no policy_rules", async () => {
      expect(await columnsWith("SELECT", "policy_versions")).toEqual(
        [...(READABLE_COLUMNS["policy_versions"] ?? [])].sort(),
      );
      expect(await columnsWith("SELECT", "policy_rules")).toEqual([]);
    });

    it("s4_publisher has rights on no table outside the bundle", async () => {
      const rows = await admin.$queryRaw<{ name: string }[]>`
        SELECT c.relname::text AS name
        FROM pg_class AS c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
          AND has_any_column_privilege('s4_publisher', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')`;

      expect(rows.map((row) => row.name).sort()).toEqual(Object.keys(READABLE_COLUMNS).sort());
    });
  });

  describe("writes", () => {
    it.each(CONFIG_TABLES)("s4_publisher cannot write %s", async (table) => {
      const rows = await admin.$queryRaw<{ writable: boolean }[]>`
        SELECT has_any_column_privilege('s4_publisher', ${table}::text::regclass, 'INSERT, UPDATE')
            OR has_table_privilege('s4_publisher', ${table}::text::regclass, 'DELETE, TRUNCATE')
            AS writable`;

      expect(rows).toEqual([{ writable: false }]);
    });

    it("s4_publisher can change only the outcome columns of a publication", async () => {
      await insertPublication(admin, 1, WORKSPACE_A, PublicationStatuses.PENDING);

      expect(await columnsWith("UPDATE", "config_publications")).toEqual(UPDATABLE_COLUMNS);
      await expect(
        publisher.$executeRaw`UPDATE config_publications SET config_version = 9`,
      ).rejects.toThrow(PERMISSION_DENIED);
      await expect(publisher.$executeRaw`DELETE FROM config_publications`).rejects.toThrow(
        PERMISSION_DENIED,
      );
      await expect(
        insertPublication(publisher, 2, WORKSPACE_A, PublicationStatuses.PENDING),
      ).rejects.toThrow(PERMISSION_DENIED);
    });

    it("s4_publisher sees every workspace's publications without a context", async () => {
      await insertPublication(admin, 1, WORKSPACE_A, PublicationStatuses.PENDING);
      await insertPublication(admin, 2, WORKSPACE_B, PublicationStatuses.PENDING);

      expect(await workspaceIds(publisher, "config_publications")).toEqual([
        WORKSPACE_A,
        WORKSPACE_B,
      ]);
    });

    it("s4_publisher finishes a pending publication", async () => {
      await insertPublication(admin, 1, WORKSPACE_A, PublicationStatuses.PENDING);

      const count = await inWorkspace(
        WORKSPACE_A,
        (tx) => tx.$executeRaw`
          UPDATE config_publications
          SET redis_status = ${PublicationStatuses.WRITTEN}, published_at = now(),
              bundle_hash = ${Buffer.alloc(32, 2)}::bytea
          WHERE workspace_id = ${WORKSPACE_A}::uuid AND config_version = 1`,
      );

      expect(count).toBe(1);
    });

    it("s4_publisher cannot finish another workspace's publication, or any without a context", async () => {
      await insertPublication(admin, 1, WORKSPACE_A, PublicationStatuses.PENDING);
      await insertPublication(admin, 2, WORKSPACE_B, PublicationStatuses.PENDING);
      const failAll = (db: TransactionClient): Promise<number> =>
        db.$executeRaw`
          UPDATE config_publications SET redis_status = ${PublicationStatuses.FAILED}`;

      expect(await failAll(publisher)).toBe(0);
      expect(await inWorkspace(WORKSPACE_A, failAll)).toBe(1);

      expect(await publicationRows()).toMatchObject([
        { workspace_id: WORKSPACE_A, redis_status: PublicationStatuses.FAILED },
        { workspace_id: WORKSPACE_B, redis_status: PublicationStatuses.PENDING },
      ]);
    });

    it.each([
      PublicationStatuses.WRITTEN,
      PublicationStatuses.SUPERSEDED,
      PublicationStatuses.FAILED,
    ])("s4_publisher cannot change a %s publication row", async (status) => {
      await insertPublication(admin, 1, WORKSPACE_A, status);
      const before = await publicationRows();

      const count = await inWorkspace(
        WORKSPACE_A,
        (tx) => tx.$executeRaw`
          UPDATE config_publications
          SET redis_status = ${PublicationStatuses.FAILED}, bundle_hash = NULL
          WHERE workspace_id = ${WORKSPACE_A}::uuid`,
      );

      expect(count).toBe(0);
      expect(await publicationRows()).toEqual(before);
    });

    it("s4_publisher cannot change a row and leave it pending", async () => {
      await insertPublication(admin, 1, WORKSPACE_A, PublicationStatuses.PENDING);

      await expect(
        inWorkspace(
          WORKSPACE_A,
          (tx) => tx.$executeRaw`UPDATE config_publications SET published_at = now()`,
        ),
      ).rejects.toThrow(RLS_VIOLATION);
    });
  });

  describe("config_request_publication_for", () => {
    it("raises the context workspace's version by one and queues a manual row", async () => {
      const versions = await inWorkspace(WORKSPACE_A, (tx) =>
        requestFor(tx, WORKSPACE_A, ConfigPublicationReasons.MANUAL),
      );

      expect(versions).toEqual([{ version: 1n }]);
      expect(await configVersion(WORKSPACE_A)).toBe(1n);
      expect(await configVersion(WORKSPACE_B)).toBe(0n);
      expect(await publicationRows()).toEqual([
        {
          workspace_id: WORKSPACE_A,
          config_version: 1n,
          reason: ConfigPublicationReasons.MANUAL,
          redis_status: PublicationStatuses.PENDING,
          error: null,
          bundle_hash: null,
          published_by: null,
          published_at: null,
        },
      ]);
    });

    it.each([
      { own: 4n, above: 57n, next: 58n },
      { own: 57n, above: 4n, next: 58n },
      { own: 57n, above: 57n, next: 58n },
    ])("goes above both $own (its own) and $above (Redis's)", async ({ own, above, next }) => {
      await admin.$executeRaw`
        UPDATE workspaces SET config_version = ${own}::bigint WHERE id = ${WORKSPACE_A}::uuid`;

      const versions = await inWorkspace(WORKSPACE_A, (tx) =>
        requestFor(tx, WORKSPACE_A, ConfigPublicationReasons.MANUAL, above),
      );

      expect(versions).toEqual([{ version: next }]);
      expect(await configVersion(WORKSPACE_A)).toBe(next);
    });

    it.each([null, -1n])("refuses the version %s", async (above) => {
      await expect(
        inWorkspace(WORKSPACE_A, (tx) =>
          requestFor(tx, WORKSPACE_A, ConfigPublicationReasons.MANUAL, above),
        ),
      ).rejects.toThrow(INVALID_PARAMETER);
    });

    it("refuses a workspace other than the one in context, NULL, and no context", async () => {
      const manual = ConfigPublicationReasons.MANUAL;

      await expect(
        inWorkspace(WORKSPACE_A, (tx) => requestFor(tx, WORKSPACE_B, manual)),
      ).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
      await expect(inWorkspace(WORKSPACE_A, (tx) => requestFor(tx, null, manual))).rejects.toThrow(
        INSUFFICIENT_PRIVILEGE,
      );
      await expect(requestFor(publisher, WORKSPACE_A, manual)).rejects.toThrow(
        INSUFFICIENT_PRIVILEGE,
      );

      expect(await publicationRows()).toEqual([]);
      expect(await configVersion(WORKSPACE_A)).toBe(0n);
    });

    it.each([ConfigPublicationReasons.KEY_REVOKED, "", null])(
      "refuses the reason %s",
      async (reason) => {
        await expect(
          inWorkspace(WORKSPACE_A, (tx) => requestFor(tx, WORKSPACE_A, reason)),
        ).rejects.toThrow(INVALID_PARAMETER);

        expect(await publicationRows()).toEqual([]);
      },
    );

    it("is executable by s4_publisher only, never by PUBLIC", async () => {
      const allowed = await admin.$queryRaw<{ role: string }[]>`
        SELECT r.rolname::text AS role FROM pg_roles AS r
        WHERE r.rolname IN ('s4_app', 's4_system', 's4_publisher')
          AND has_function_privilege(r.rolname, ${SIGNATURE}::text::regprocedure, 'EXECUTE')`;
      const publicGrants = await admin.$queryRaw<unknown[]>`
        SELECT 1 FROM pg_proc AS p, aclexplode(p.proacl) AS acl
        WHERE p.oid = ${SIGNATURE}::text::regprocedure AND acl.grantee = 0`;

      expect(allowed).toEqual([{ role: "s4_publisher" }]);
      expect(publicGrants).toEqual([]);
    });

    it("is the only definer function s4_publisher can run", async () => {
      const runnable = await admin.$queryRaw<{ name: string }[]>`
        SELECT p.proname::text AS name FROM pg_proc AS p
        WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
          AND has_function_privilege('s4_publisher', p.oid, 'EXECUTE')`;

      expect(runnable).toEqual([{ name: FUNCTION_NAME }]);
    });

    it("s4_app cannot call it", async () => {
      await expect(
        inWorkspace(
          WORKSPACE_A,
          (tx) => requestFor(tx, WORKSPACE_A, ConfigPublicationReasons.MANUAL),
          app,
        ),
      ).rejects.toThrow(PERMISSION_DENIED);
    });
  });
});
