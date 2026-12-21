import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withUser, withWorkspace } from "../../../src/shared/infrastructure/prisma/rls-context.ts";
import { requireUrl, rowId } from "../retention/retention-seed.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

const UPSTREAM_A = rowId(100);
const UPSTREAM_A2 = rowId(101);
const UPSTREAM_B = rowId(102);
const CREDENTIAL_A = rowId(110);
const CREDENTIAL_A_OLD = rowId(111);
const CREDENTIAL_B = rowId(112);

const PERMISSION_DENIED = /permission denied/i;
const RLS_REFUSED = /row-level security|42501/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const FOREIGN_KEY_VIOLATION = /foreign key|23503/i;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface UpstreamRow {
  name: string;
  kind: string;
  provider: string | null;
  baseUrl: string | null;
  transport: string | null;
  authType: string;
  authHeaderName: string | null;
  status: string;
  lastError: string | null;
}

const MCP_REMOTE: UpstreamRow = {
  name: "remote-one",
  kind: "mcp_remote",
  provider: null,
  baseUrl: "https://mcp.example.com/v1",
  transport: "streamable_http",
  authType: "bearer",
  authHeaderName: null,
  status: "active",
  lastError: null,
};

const LLM_PROVIDER: UpstreamRow = {
  ...MCP_REMOTE,
  name: "llm-one",
  kind: "llm_provider",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  transport: null,
};

const MCP_LOCAL: UpstreamRow = {
  ...MCP_REMOTE,
  name: "local-one",
  kind: "mcp_local",
  baseUrl: null,
  transport: "stdio",
  authType: "none",
};

interface CredentialRow {
  credentialVersion: number;
  ciphertext: Buffer;
  nonce: Buffer;
  wrappedDek: Buffer;
  kekId: string;
  isCurrent: boolean;
  credentialHint: string;
}

const VALID_CREDENTIAL: CredentialRow = {
  credentialVersion: 1,
  ciphertext: Buffer.alloc(32, 1),
  nonce: Buffer.alloc(12, 2),
  wrappedDek: Buffer.alloc(60, 3),
  kekId: "local-test-1",
  isCurrent: true,
  credentialHint: "1234",
};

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
  overrides: Partial<UpstreamRow> = {},
): Promise<number> {
  const row = { ...MCP_REMOTE, ...overrides };
  return db.$executeRaw`
    INSERT INTO upstreams (id, workspace_id, name, kind, provider, base_url, transport, auth_type,
      auth_header_name, status, last_error, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${row.name}, ${row.kind}, ${row.provider}::text,
      ${row.baseUrl}::text, ${row.transport}::text, ${row.authType}, ${row.authHeaderName}::text,
      ${row.status}, ${row.lastError}::text, now())`;
}

function insertCredential(
  db: Queryable,
  id: string,
  workspaceId: string,
  upstreamId: string,
  overrides: Partial<CredentialRow> = {},
): Promise<number> {
  const row = { ...VALID_CREDENTIAL, ...overrides };
  return db.$executeRaw`
    INSERT INTO upstream_credentials (id, workspace_id, upstream_id, credential_version,
      ciphertext, nonce, wrapped_dek, kek_id, is_current, credential_hint)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${upstreamId}::uuid, ${row.credentialVersion},
      ${row.ciphertext}::bytea, ${row.nonce}::bytea, ${row.wrappedDek}::bytea, ${row.kekId},
      ${row.isCurrent}, ${row.credentialHint})`;
}

async function seedTenants(admin: PrismaClient): Promise<void> {
  await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
  await insertUser(admin, USER_A, "alice@example.com");
  await insertUser(admin, USER_B, "bob@example.com");
  await insertWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
  await insertWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
}

async function affectedOrZeroOnRls(work: Promise<number>): Promise<number> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof Error && RLS_REFUSED.test(error.message)) {
      return 0;
    }
    throw error;
  }
}

describe("agents and upstreams migrations: upstreams and upstream_credentials", () => {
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

  async function currentFlag(id: string): Promise<boolean | undefined> {
    const rows = await admin.$queryRaw<{ is_current: boolean }[]>`
      SELECT is_current FROM upstream_credentials WHERE id = ${id}::uuid`;
    return rows[0]?.is_current;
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

  it("s4_app cannot SELECT upstream_credentials ciphertext, nonce or wrapped_dek", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

    await expect(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw`SELECT ciphertext FROM upstream_credentials`,
      ),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) => tx.$queryRaw`SELECT nonce FROM upstream_credentials`),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw`SELECT wrapped_dek FROM upstream_credentials`,
      ),
    ).rejects.toThrow(PERMISSION_DENIED);

    const rows = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string; credential_version: number; kek_id: string }[]>`
        SELECT id, credential_version, kek_id, is_current, credential_hint
        FROM upstream_credentials`,
    );
    expect(rows.map((row) => row.id)).toEqual([CREDENTIAL_A]);
    expect(rows[0]?.credential_version).toBe(1);
    expect(rows[0]?.kek_id).toBe("local-test-1");
  });

  it("s4_app cannot DELETE from upstream_credentials or upstreams", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

    await expect(
      withWorkspace(app, contextA, (tx) => tx.$executeRaw`DELETE FROM upstream_credentials`),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) => tx.$executeRaw`DELETE FROM upstreams`),
    ).rejects.toThrow(PERMISSION_DENIED);
  });

  describe("s4_app can update only the allowed columns", () => {
    const refusedUpstreamUpdates: readonly {
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        column: "name",
        run: (db) => db.$executeRaw`UPDATE upstreams SET name = 'renamed-one'`,
      },
      {
        column: "kind",
        run: (db) => db.$executeRaw`UPDATE upstreams SET kind = 'mcp_local'`,
      },
      {
        column: "workspace_id",
        run: (db) => db.$executeRaw`UPDATE upstreams SET workspace_id = ${WORKSPACE_B}::uuid`,
      },
      {
        column: "created_by",
        run: (db) => db.$executeRaw`UPDATE upstreams SET created_by = ${USER_B}::uuid`,
      },
    ];

    it.each(refusedUpstreamUpdates)("upstreams.$column is refused", async ({ run }) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);

      await expect(withWorkspace(app, contextA, run)).rejects.toThrow(PERMISSION_DENIED);
    });

    it("upstreams base_url, status, updated_at, version and archived_at are allowed", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);

      const updated = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE upstreams
          SET base_url = 'https://mcp.example.com/v2', status = 'disabled', updated_at = now(),
            version = version + 1, archived_at = now()
          WHERE id = ${UPSTREAM_A}::uuid`,
      );

      expect(updated).toBe(1);
      const rows = await admin.$queryRaw<{ base_url: string; status: string; version: number }[]>`
        SELECT base_url, status, version FROM upstreams WHERE id = ${UPSTREAM_A}::uuid`;
      expect(rows).toEqual([
        { base_url: "https://mcp.example.com/v2", status: "disabled", version: 2 },
      ]);
    });

    const refusedCredentialUpdates: readonly {
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        column: "ciphertext",
        run: (db) =>
          db.$executeRaw`UPDATE upstream_credentials SET ciphertext = ${Buffer.alloc(32, 9)}::bytea`,
      },
      {
        column: "nonce",
        run: (db) =>
          db.$executeRaw`UPDATE upstream_credentials SET nonce = ${Buffer.alloc(12, 9)}::bytea`,
      },
      {
        column: "wrapped_dek",
        run: (db) =>
          db.$executeRaw`UPDATE upstream_credentials SET wrapped_dek = ${Buffer.alloc(60, 9)}::bytea`,
      },
      {
        column: "kek_id",
        run: (db) => db.$executeRaw`UPDATE upstream_credentials SET kek_id = 'other-key'`,
      },
      {
        column: "credential_version",
        run: (db) => db.$executeRaw`UPDATE upstream_credentials SET credential_version = 7`,
      },
    ];

    it.each(refusedCredentialUpdates)(
      "upstream_credentials.$column is refused",
      async ({ run }) => {
        await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
        await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

        await expect(withWorkspace(app, contextA, run)).rejects.toThrow(PERMISSION_DENIED);
      },
    );

    it("upstream_credentials.is_current may be set to false", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

      const updated = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE upstream_credentials SET is_current = false WHERE id = ${CREDENTIAL_A}::uuid`,
      );

      expect(updated).toBe(1);
      expect(await currentFlag(CREDENTIAL_A)).toBe(false);
    });
  });

  it("a retired credential cannot become current again", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);
    await withWorkspace(
      app,
      contextA,
      (tx) => tx.$executeRaw`
        UPDATE upstream_credentials SET is_current = false WHERE id = ${CREDENTIAL_A}::uuid`,
    );

    const revived = await affectedOrZeroOnRls(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE upstream_credentials SET is_current = true WHERE id = ${CREDENTIAL_A}::uuid`,
      ),
    );

    expect(revived).toBe(0);
    expect(await currentFlag(CREDENTIAL_A)).toBe(false);
  });

  it("a credential update in another workspace's context affects 0 rows", async () => {
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await insertCredential(admin, CREDENTIAL_B, WORKSPACE_B, UPSTREAM_B);

    const updated = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$executeRaw`
        UPDATE upstream_credentials SET is_current = false WHERE id = ${CREDENTIAL_B}::uuid`,
    );
    const upstreamUpdated = await withWorkspace(
      app,
      contextA,
      (tx) =>
        tx.$executeRaw`UPDATE upstreams SET status = 'disabled' WHERE id = ${UPSTREAM_B}::uuid`,
    );

    expect(updated).toBe(0);
    expect(upstreamUpdated).toBe(0);
    expect(await currentFlag(CREDENTIAL_B)).toBe(true);
  });

  it("workspace A sees no upstreams or credentials of workspace B, and cannot insert into B", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await insertCredential(admin, CREDENTIAL_B, WORKSPACE_B, UPSTREAM_B);

    const upstreams = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM upstreams`,
    );
    const credentials = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM upstream_credentials`,
    );

    expect(upstreams.map((row) => row.id)).toEqual([UPSTREAM_A]);
    expect(credentials.map((row) => row.id)).toEqual([CREDENTIAL_A]);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertUpstream(tx, UPSTREAM_A2, WORKSPACE_B, { name: "remote-two" }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertCredential(tx, rowId(120), WORKSPACE_B, UPSTREAM_B, { credentialVersion: 2 }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
  });

  it("a credential whose upstream belongs to another workspace fails the composite foreign key", async () => {
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);

    await expect(insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_B)).rejects.toThrow(
      FOREIGN_KEY_VIOLATION,
    );
  });

  it("without app.workspace_id the upstream tables return no rows", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

    const upstreams = await withUser(
      app,
      USER_A,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM upstreams`,
    );
    const credentials = await withUser(
      app,
      USER_A,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM upstream_credentials`,
    );

    expect(upstreams).toEqual([]);
    expect(credentials).toEqual([]);
    await expect(
      withUser(app, USER_A, (tx) =>
        insertUpstream(tx, UPSTREAM_A2, WORKSPACE_A, { name: "remote-two" }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      withUser(app, USER_A, (tx) =>
        insertCredential(tx, rowId(120), WORKSPACE_A, UPSTREAM_A, { credentialVersion: 2 }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
  });

  it("only one current credential per upstream (partial unique index)", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A);

    await expect(
      insertCredential(admin, CREDENTIAL_A_OLD, WORKSPACE_A, UPSTREAM_A, { credentialVersion: 2 }),
    ).rejects.toThrow(UNIQUE_VIOLATION);

    await insertCredential(admin, CREDENTIAL_A_OLD, WORKSPACE_A, UPSTREAM_A, {
      credentialVersion: 2,
      isCurrent: false,
    });
  });

  it("credential_version is unique per upstream", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A, { name: "remote-two" });
    await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A, { isCurrent: false });

    await expect(
      insertCredential(admin, CREDENTIAL_A_OLD, WORKSPACE_A, UPSTREAM_A, { isCurrent: false }),
    ).rejects.toThrow(UNIQUE_VIOLATION);

    await insertCredential(admin, CREDENTIAL_A_OLD, WORKSPACE_A, UPSTREAM_A2, {
      isCurrent: false,
    });
  });

  describe("CHECKs refuse bad upstream rows", () => {
    it.each([
      ["remote", MCP_REMOTE],
      ["llm provider", LLM_PROVIDER],
      ["local", MCP_LOCAL],
      ["custom header", { ...MCP_REMOTE, authType: "custom_header", authHeaderName: "X-Api-Key" }],
    ])("accepts a valid %s row", async (_label, row) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A, row);
    });

    const badRows: readonly [string, Partial<UpstreamRow>][] = [
      ["a name that is too short", { name: "a" }],
      ["a name that is too long", { name: "a".repeat(51) }],
      ["a name with upper case", { name: "Remote" }],
      ["a name with a space", { name: "re mote" }],
      ["a name with a slash", { name: "re/mote" }],
      ["an unknown kind", { kind: "mcp_other" }],
      ["an unknown provider", { ...LLM_PROVIDER, provider: "mistral" }],
      ["an unknown transport", { transport: "websocket" }],
      ["an unknown auth_type", { authType: "oauth" }],
      ["an unknown status", { status: "deleted" }],
      ["a base_url that is not https", { baseUrl: "http://mcp.example.com/v1" }],
      ["a base_url over 2048 characters", { baseUrl: `https://${"a".repeat(2041)}` }],
      ["custom_header without auth_header_name", { authType: "custom_header" }],
      ["auth_header_name with another auth_type", { authHeaderName: "X-Api-Key" }],
      ["mcp_local with a base_url", { ...MCP_LOCAL, baseUrl: "https://mcp.example.com/v1" }],
      ["mcp_local with bearer auth", { ...MCP_LOCAL, authType: "bearer" }],
      ["mcp_local with a remote transport", { ...MCP_LOCAL, transport: "sse" }],
      ["mcp_local without a transport", { ...MCP_LOCAL, transport: null }],
      ["mcp_remote without a base_url", { baseUrl: null }],
      ["mcp_remote with stdio", { transport: "stdio" }],
      ["mcp_remote without a transport", { transport: null }],
      ["mcp_remote with a provider", { provider: "openai" }],
      ["llm_provider without a provider", { ...LLM_PROVIDER, provider: null }],
      ["llm_provider without a base_url", { ...LLM_PROVIDER, baseUrl: null }],
      ["llm_provider with a transport", { ...LLM_PROVIDER, transport: "sse" }],
      ["a last_error over 1000 characters", { lastError: "e".repeat(1001) }],
    ];

    it.each(badRows)("refuses %s", async (_label, overrides) => {
      await expect(insertUpstream(admin, UPSTREAM_A, WORKSPACE_A, overrides)).rejects.toThrow(
        CHECK_VIOLATION,
      );
    });
  });

  describe("CHECKs refuse bad credential rows", () => {
    const badCredentials: readonly [string, Partial<CredentialRow>][] = [
      ["credential_version 0", { credentialVersion: 0 }],
      ["a nonce of 11 bytes", { nonce: Buffer.alloc(11, 2) }],
      ["a nonce of 13 bytes", { nonce: Buffer.alloc(13, 2) }],
      ["a ciphertext shorter than 17 bytes", { ciphertext: Buffer.alloc(16, 1) }],
      ["an empty wrapped_dek", { wrappedDek: Buffer.alloc(0) }],
      ["an empty kek_id", { kekId: "" }],
      ["a credential_hint over 4 characters", { credentialHint: "12345" }],
    ];

    it.each(badCredentials)("refuses %s", async (_label, overrides) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);

      await expect(
        insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A, overrides),
      ).rejects.toThrow(CHECK_VIOLATION);
    });

    it("accepts a ciphertext of exactly 17 bytes and an empty hint", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);

      await insertCredential(admin, CREDENTIAL_A, WORKSPACE_A, UPSTREAM_A, {
        ciphertext: Buffer.alloc(17, 1),
        credentialHint: "",
      });
    });
  });

  it("the live upstream name is unique per workspace and reusable after archive", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);

    await expect(insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A)).rejects.toThrow(UNIQUE_VIOLATION);

    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await admin.$executeRaw`UPDATE upstreams SET archived_at = now() WHERE id = ${UPSTREAM_A}::uuid`;
    await insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A);
  });
});
