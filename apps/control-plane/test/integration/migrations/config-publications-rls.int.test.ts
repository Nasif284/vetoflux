import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { PublicationStatuses } from "../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { PolicyStatuses } from "../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PolicyVersionId } from "../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import {
  CONFIG_PUBLICATION_REASON_VALUES,
  ConfigPublicationReasons,
} from "../../../src/shared/domain/enums/config-publication-reasons.enum.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  type TransactionClient,
  withUser,
  withWorkspace,
} from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { seedVersion } from "../policies/policies-seed.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const MISSING_WORKSPACE = "0190a1b2-0000-7000-8000-0000000000cc";

const PUBLICATION_A = rowId(300);
const PUBLICATION_A2 = rowId(301);
const PUBLICATION_B = rowId(302);
const POLICY_VERSION = rowId(310);

const PERMISSION_DENIED = /permission denied/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const INSUFFICIENT_PRIVILEGE = /42501|insufficient_privilege/i;
const INVALID_PARAMETER = /22023|invalid_parameter_value/i;
const CALLER_FAILED = /caller failed after the request/;

const SIGNATURE = "config_request_publication(text)";
const FUNCTION_NAME = "config_request_publication";

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface IPublicationSeed {
  configVersion: number;
  redisStatus: string;
  bundleHash: Buffer | null;
}

const PENDING_PUBLICATION: IPublicationSeed = {
  configVersion: 1,
  redisStatus: PublicationStatuses.PENDING,
  bundleHash: null,
};

interface IPublicationRow {
  workspace_id: string;
  config_version: bigint;
  policy_version_id: string | null;
  reason: string;
  bundle_hash: Uint8Array | null;
  redis_status: string;
  error: string | null;
  published_by: string | null;
  published_at: Date | null;
}

interface IWorkspaceRow {
  id: string;
  config_version: bigint;
  version: number;
  updated_at: string;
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

function insertPublication(
  db: Queryable,
  id: string,
  workspaceId: string,
  overrides: Partial<IPublicationSeed> = {},
): Promise<number> {
  const row = { ...PENDING_PUBLICATION, ...overrides };
  return db.$executeRaw`
    INSERT INTO config_publications (id, workspace_id, config_version, reason, redis_status,
      bundle_hash)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${row.configVersion}::bigint,
      ${ConfigPublicationReasons.AGENT_CHANGED}, ${row.redisStatus}, ${row.bundleHash}::bytea)`;
}

async function seedTenants(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
  await insertUser(admin, USER_A, "alice@example.com");
  await insertUser(admin, USER_B, "bob@example.com");
  await insertWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
  await insertWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
}

async function request(db: Queryable, reason: string | null): Promise<bigint | undefined> {
  const rows = await db.$queryRaw<{ config_version: bigint }[]>`
    SELECT config_request_publication(${reason}::text) AS config_version`;
  return rows[0]?.config_version;
}

describe("config_publications migration: table, RLS and config_request_publication", () => {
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

  function publications(): Promise<IPublicationRow[]> {
    return admin.$queryRaw<IPublicationRow[]>`
      SELECT workspace_id, config_version, policy_version_id, reason, bundle_hash, redis_status,
        error, published_by, published_at
      FROM config_publications
      ORDER BY workspace_id, config_version`;
  }

  function workspaces(): Promise<IWorkspaceRow[]> {
    return admin.$queryRaw<IWorkspaceRow[]>`
      SELECT id, config_version, version, updated_at::text AS updated_at
      FROM workspaces
      ORDER BY id`;
  }

  async function workspace(id: string): Promise<IWorkspaceRow | undefined> {
    const rows = await workspaces();
    return rows.find((row) => row.id === id);
  }

  async function state(): Promise<{
    workspaces: IWorkspaceRow[];
    publications: IPublicationRow[];
  }> {
    return { workspaces: await workspaces(), publications: await publications() };
  }

  function requestInA(reason: string | null): Promise<bigint | undefined> {
    return withWorkspace(app, contextA, (tx) => request(tx, reason));
  }

  // A workspace context with no app.user_id, as a job without a signed-in person has.
  function withoutUser<T>(work: (tx: TransactionClient) => Promise<T>): Promise<T> {
    return app.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.workspace_id', ${WORKSPACE_A}, true)`;
      return work(tx);
    });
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

  it("s4_app cannot UPDATE workspaces.config_version or INSERT config_publications directly", async () => {
    await insertPublication(admin, PUBLICATION_A, WORKSPACE_A);
    const before = await state();

    await expect(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`UPDATE workspaces SET config_version = config_version + 1`,
      ),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertPublication(tx, PUBLICATION_A2, WORKSPACE_A, { configVersion: 2 }),
      ),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE config_publications SET redis_status = ${PublicationStatuses.FAILED}`,
      ),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) => tx.$executeRaw`DELETE FROM config_publications`),
    ).rejects.toThrow(PERMISSION_DENIED);

    expect(await state()).toEqual(before);
  });

  describe("config_request_publication raises and changes nothing", () => {
    it("without app.workspace_id", async () => {
      const before = await state();

      await expect(request(app, ConfigPublicationReasons.AGENT_CHANGED)).rejects.toThrow(
        INSUFFICIENT_PRIVILEGE,
      );
      await expect(
        withUser(app, USER_A, (tx) => request(tx, ConfigPublicationReasons.AGENT_CHANGED)),
      ).rejects.toThrow(INSUFFICIENT_PRIVILEGE);

      expect(await state()).toEqual(before);
    });

    const refusedReasons: readonly { label: string; reason: string | null }[] = [
      { label: "NULL", reason: null },
      { label: "empty", reason: "" },
      { label: "unknown", reason: "not_a_reason" },
      { label: "manual", reason: ConfigPublicationReasons.MANUAL },
    ];

    it.each(refusedReasons)("for a $label reason", async ({ reason }) => {
      const before = await state();

      await expect(requestInA(reason)).rejects.toThrow(INVALID_PARAMETER);

      expect(await state()).toEqual(before);
    });

    it("for a context workspace that does not exist", async () => {
      // The control: the same call works for a real workspace, so the refusal is not incidental.
      await requestInA(ConfigPublicationReasons.AGENT_CHANGED);
      const before = await state();

      await expect(
        withWorkspace(app, { workspaceId: MISSING_WORKSPACE, userId: USER_A }, (tx) =>
          request(tx, ConfigPublicationReasons.AGENT_CHANGED),
        ),
      ).rejects.toThrow();

      expect(await state()).toEqual(before);
    });
  });

  it.each(
    CONFIG_PUBLICATION_REASON_VALUES.filter((reason) => reason !== ConfigPublicationReasons.MANUAL),
  )("config_request_publication accepts the reason %s", async (reason) => {
    expect(await requestInA(reason)).toBe(1n);

    expect((await publications()).map((row) => row.reason)).toEqual([reason]);
  });

  it("config_request_publication increments by one and inserts a pending row in the same transaction", async () => {
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: PolicyVersionId.create(POLICY_VERSION),
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });
    await admin.$executeRaw`
      UPDATE workspaces
      SET config_version = 7, active_policy_version_id = ${POLICY_VERSION}::uuid
      WHERE id = ${WORKSPACE_A}::uuid`;
    const before = await workspace(WORKSPACE_A);

    const returned = await requestInA(ConfigPublicationReasons.KEY_CREATED);

    expect(returned).toBe(8n);
    expect(await workspace(WORKSPACE_A)).toEqual({ ...before, config_version: 8n });
    expect(await publications()).toEqual([
      {
        workspace_id: WORKSPACE_A,
        config_version: 8n,
        policy_version_id: POLICY_VERSION,
        reason: ConfigPublicationReasons.KEY_CREATED,
        bundle_hash: null,
        redis_status: PublicationStatuses.PENDING,
        error: null,
        published_by: USER_A,
        published_at: null,
      },
    ]);
  });

  it("records a null published_by and policy_version_id when neither is set", async () => {
    await withoutUser((tx) => request(tx, ConfigPublicationReasons.UPSTREAM_CHANGED));

    const rows = await publications();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.published_by).toBeNull();
    expect(rows[0]?.policy_version_id).toBeNull();
  });

  it("two requests in one transaction give consecutive versions", async () => {
    const versions = await withWorkspace(app, contextA, async (tx) => [
      await request(tx, ConfigPublicationReasons.AGENT_CHANGED),
      await request(tx, ConfigPublicationReasons.KEY_REVOKED),
    ]);

    expect(versions).toEqual([1n, 2n]);
    expect((await publications()).map((row) => row.config_version)).toEqual([1n, 2n]);
    expect((await workspace(WORKSPACE_A))?.config_version).toBe(2n);
  });

  it("a rollback of the caller's transaction undoes both the version bump and the row", async () => {
    const returned: (bigint | undefined)[] = [];

    await expect(
      withWorkspace(app, contextA, async (tx) => {
        returned.push(await request(tx, ConfigPublicationReasons.AGENT_CHANGED));
        throw new Error("caller failed after the request");
      }),
    ).rejects.toThrow(CALLER_FAILED);

    expect(returned).toEqual([1n]);
    expect((await workspace(WORKSPACE_A))?.config_version).toBe(0n);
    expect(await publications()).toEqual([]);
  });

  it("parallel requests get distinct consecutive versions", async () => {
    const versions = await Promise.all(
      Array.from({ length: 5 }, () => requestInA(ConfigPublicationReasons.AGENT_CHANGED)),
    );

    expect(versions.map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect((await publications()).map((row) => row.config_version)).toEqual([1n, 2n, 3n, 4n, 5n]);
    expect((await workspace(WORKSPACE_A))?.config_version).toBe(5n);
  });

  it("a request in workspace A leaves workspace B's version and publications alone", async () => {
    await withWorkspace(app, contextB, (tx) => request(tx, ConfigPublicationReasons.AGENT_CHANGED));
    const workspaceB = await workspace(WORKSPACE_B);
    const publicationsOfB = await publications();

    await requestInA(ConfigPublicationReasons.AGENT_CHANGED);

    expect(await workspace(WORKSPACE_B)).toEqual(workspaceB);
    const after = await publications();
    expect(after.filter((row) => row.workspace_id === WORKSPACE_B)).toEqual(publicationsOfB);
    expect(after.map((row) => row.workspace_id)).toEqual([WORKSPACE_A, WORKSPACE_B]);
  });

  it("workspace A sees no publications of workspace B, and no context sees none", async () => {
    await insertPublication(admin, PUBLICATION_A, WORKSPACE_A);
    await insertPublication(admin, PUBLICATION_B, WORKSPACE_B);

    const seenByA = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM config_publications`,
    );
    const seenWithout = await app.$queryRaw<{ id: string }[]>`SELECT id FROM config_publications`;
    const seenByUserOnly = await withUser(
      app,
      USER_A,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM config_publications`,
    );

    expect(seenByA).toEqual([{ id: PUBLICATION_A }]);
    expect(seenWithout).toEqual([]);
    expect(seenByUserOnly).toEqual([]);
  });

  it("s4_system can neither SELECT config_publications nor execute config_request_publication", async () => {
    await expect(system.$queryRaw`SELECT id FROM config_publications`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(
      withWorkspace(system, contextA, (tx) => request(tx, ConfigPublicationReasons.AGENT_CHANGED)),
    ).rejects.toThrow(PERMISSION_DENIED);
  });

  it("the new functions are not executable by PUBLIC", async () => {
    const publicGrants = await admin.$queryRaw<{ grantee: number }[]>`
      SELECT a.grantee::int AS grantee
      FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.proname = ${FUNCTION_NAME} AND a.privilege_type = 'EXECUTE' AND a.grantee = 0`;
    const grantees = await admin.$queryRaw<{ name: string }[]>`
      SELECT r.rolname::text AS name
      FROM pg_proc p
        CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        JOIN pg_roles r ON r.oid = a.grantee
      WHERE p.proname = ${FUNCTION_NAME} AND a.privilege_type = 'EXECUTE'
        AND a.grantee <> p.proowner`;
    const appCanExecute = await admin.$queryRaw<{ ok: boolean }[]>`
      SELECT has_function_privilege('s4_app', ${SIGNATURE}::text, 'EXECUTE') AS ok`;

    expect(publicGrants).toEqual([]);
    expect(grantees).toEqual([{ name: "s4_app" }]);
    expect(appCanExecute).toEqual([{ ok: true }]);
  });

  it("the function is SECURITY DEFINER with a search_path that ends in pg_temp", async () => {
    const definition = await admin.$queryRaw<{ definer: boolean; config: string[] | null }[]>`
      SELECT prosecdef AS definer, proconfig AS config FROM pg_proc WHERE proname = ${FUNCTION_NAME}`;

    expect(definition).toHaveLength(1);
    expect(definition[0]?.definer).toBe(true);
    const searchPath = (definition[0]?.config ?? []).find((entry) =>
      entry.startsWith("search_path="),
    );
    // Security: pg_temp last, so a caller's temporary table can never shadow a real one.
    expect(searchPath).toMatch(/pg_temp"?$/);
  });

  describe("CHECKs refuse bad publication rows", () => {
    it.each([31, 33])("a written row with a %i-byte bundle_hash", async (length) => {
      await expect(
        insertPublication(admin, PUBLICATION_A, WORKSPACE_A, {
          redisStatus: PublicationStatuses.WRITTEN,
          bundleHash: Buffer.alloc(length, 1),
        }),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it("a written row without bundle_hash", async () => {
      await expect(
        insertPublication(admin, PUBLICATION_A, WORKSPACE_A, {
          redisStatus: PublicationStatuses.WRITTEN,
        }),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it.each([
      PublicationStatuses.PENDING,
      PublicationStatuses.SUPERSEDED,
      PublicationStatuses.FAILED,
    ])("a %s row with a bundle_hash", async (redisStatus) => {
      await expect(
        insertPublication(admin, PUBLICATION_A, WORKSPACE_A, {
          redisStatus,
          bundleHash: Buffer.alloc(32, 1),
        }),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it("a second row with the same workspace_id and config_version", async () => {
      await insertPublication(admin, PUBLICATION_A, WORKSPACE_A);

      await expect(insertPublication(admin, PUBLICATION_A2, WORKSPACE_A)).rejects.toThrow(
        UNIQUE_VIOLATION,
      );
    });
  });

  it("accepts a written row with a 32-byte bundle_hash", async () => {
    const inserted = await insertPublication(admin, PUBLICATION_A, WORKSPACE_A, {
      redisStatus: PublicationStatuses.WRITTEN,
      bundleHash: Buffer.alloc(32, 1),
    });

    expect(inserted).toBe(1);
  });

  it("keeps the publication with a null published_by when the requesting user is deleted", async () => {
    await insertUser(admin, USER_C, "carol@example.com");
    await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_C }, (tx) =>
      request(tx, ConfigPublicationReasons.AGENT_CHANGED),
    );
    expect((await publications()).map((row) => row.published_by)).toEqual([USER_C]);

    await admin.$executeRaw`DELETE FROM users WHERE id = ${USER_C}::uuid`;

    expect((await publications()).map((row) => row.published_by)).toEqual([null]);
  });
});
