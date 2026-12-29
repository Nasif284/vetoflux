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
const AGENT_A = rowId(200);
const AGENT_A2 = rowId(201);
const AGENT_B = rowId(202);
const KEY_A = rowId(210);
const KEY_A2 = rowId(211);
const KEY_B = rowId(212);
const GRANT_A = rowId(220);
const GRANT_A2 = rowId(221);
const GRANT_B = rowId(222);

const PERMISSION_DENIED = /permission denied/i;
const RLS_REFUSED = /row-level security|42501/i;
const CHECK_VIOLATION = /check constraint|23514/i;
const UNIQUE_VIOLATION = /unique|23505/i;
const FOREIGN_KEY_VIOLATION = /foreign key|23503/i;
const INSUFFICIENT_PRIVILEGE = /42501|insufficient_privilege/i;
const LOCK_NOT_AVAILABLE = /55P03|could not obtain lock/i;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

interface IUpstreamRow {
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

const MCP_REMOTE: IUpstreamRow = {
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

const LLM_PROVIDER: IUpstreamRow = {
  ...MCP_REMOTE,
  name: "llm-one",
  kind: "llm_provider",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  transport: null,
};

const MCP_LOCAL: IUpstreamRow = {
  ...MCP_REMOTE,
  name: "local-one",
  kind: "mcp_local",
  baseUrl: null,
  transport: "stdio",
  authType: "none",
};

interface ICredentialRow {
  credentialVersion: number;
  ciphertext: Buffer;
  nonce: Buffer;
  wrappedDek: Buffer;
  kekId: string;
  isCurrent: boolean;
  credentialHint: string;
}

const VALID_CREDENTIAL: ICredentialRow = {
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
  overrides: Partial<IUpstreamRow> = {},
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
  overrides: Partial<ICredentialRow> = {},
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

interface IAgentRow {
  name: string;
  description: string | null;
  environment: string;
  status: string;
  dailyBudgetMicros: number | null;
  sessionBudgetMicros: number | null;
  maxIdenticalCalls: number;
  loopWindowSeconds: number;
  maxCallsPerMinute: number;
  maxCallsPerDay: number | null;
}

const VALID_AGENT: IAgentRow = {
  name: "support-bot",
  description: null,
  environment: "production",
  status: "active",
  dailyBudgetMicros: null,
  sessionBudgetMicros: null,
  maxIdenticalCalls: 3,
  loopWindowSeconds: 120,
  maxCallsPerMinute: 600,
  maxCallsPerDay: null,
};

const KEY_CREATED_AT = new Date("2026-01-01T00:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

interface IKeyRow {
  mode: string;
  keyPrefix: string;
  keyHash: Buffer;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

const VALID_KEY: IKeyRow = {
  mode: "live",
  keyPrefix: "vf_live_abcd",
  keyHash: Buffer.alloc(32, 1),
  createdAt: KEY_CREATED_AT,
  expiresAt: null,
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
};

interface IGrantRow {
  toolScope: string;
  allowedToolNames: string[] | null;
  allowedModels: string[] | null;
  maxOutputTokens: number | null;
}

const VALID_GRANT: IGrantRow = {
  toolScope: "all",
  allowedToolNames: [],
  allowedModels: [],
  maxOutputTokens: null,
};

function insertAgent(
  db: Queryable,
  id: string,
  workspaceId: string,
  overrides: Partial<IAgentRow> = {},
): Promise<number> {
  const row = { ...VALID_AGENT, ...overrides };
  return db.$executeRaw`
    INSERT INTO agents (id, workspace_id, name, description, environment, status,
      daily_budget_micros, session_budget_micros, max_identical_calls, loop_window_seconds,
      max_calls_per_minute, max_calls_per_day, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${row.name}, ${row.description}::text,
      ${row.environment}, ${row.status}, ${row.dailyBudgetMicros}::bigint,
      ${row.sessionBudgetMicros}::bigint, ${row.maxIdenticalCalls}::int,
      ${row.loopWindowSeconds}::int, ${row.maxCallsPerMinute}::int, ${row.maxCallsPerDay}::int,
      now())`;
}

function insertKey(
  db: Queryable,
  id: string,
  workspaceId: string,
  agentId: string,
  overrides: Partial<IKeyRow> = {},
): Promise<number> {
  const row = { ...VALID_KEY, ...overrides };
  return db.$executeRaw`
    INSERT INTO agent_keys (id, workspace_id, agent_id, mode, key_prefix, key_hash, created_at,
      expires_at, revoked_at, revoked_by, revoke_reason)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${agentId}::uuid, ${row.mode}, ${row.keyPrefix},
      ${row.keyHash}::bytea, ${row.createdAt}::timestamptz, ${row.expiresAt}::timestamptz,
      ${row.revokedAt}::timestamptz, ${row.revokedBy}::uuid, ${row.revokeReason}::text)`;
}

function insertGrant(
  db: Queryable,
  id: string,
  workspaceId: string,
  agentId: string,
  upstreamId: string,
  overrides: Partial<IGrantRow> = {},
): Promise<number> {
  const row = { ...VALID_GRANT, ...overrides };
  return db.$executeRaw`
    INSERT INTO agent_grants (id, workspace_id, agent_id, upstream_id, tool_scope,
      allowed_tool_names, allowed_models, max_output_tokens, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${agentId}::uuid, ${upstreamId}::uuid,
      ${row.toolScope}, ${row.allowedToolNames}::text[], ${row.allowedModels}::text[],
      ${row.maxOutputTokens}::int, now())`;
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

    const badRows: readonly [string, Partial<IUpstreamRow>][] = [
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
      ["a base_url with a tab", { baseUrl: "https://mcp.exa\tmple.com/v1" }],
      ["a base_url with a newline", { baseUrl: "https://mcp.example.com\n/v1" }],
      ["a base_url with a space", { baseUrl: "https://mcp.example.com/a b" }],
      ["a base_url with a backslash", { baseUrl: "https://mcp.example.com\\@127.0.0.1/" }],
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
    const badCredentials: readonly [string, Partial<ICredentialRow>][] = [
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
describe("agents and upstreams migrations: agents, agent_keys, agent_grants and the cross-module functions", () => {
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

  async function seedBothWorkspaces(): Promise<void> {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await insertAgent(admin, AGENT_A, WORKSPACE_A);
    await insertAgent(admin, AGENT_B, WORKSPACE_B);
    await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A);
    await insertKey(admin, KEY_B, WORKSPACE_B, AGENT_B, {
      keyHash: Buffer.alloc(32, 2),
    });
    await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
    await insertGrant(admin, GRANT_B, WORKSPACE_B, AGENT_B, UPSTREAM_B);
  }

  interface IKeyState {
    revoked_by: string | null;
    revoke_reason: string | null;
    revoked_at: Date | null;
  }

  async function keyState(id: string): Promise<IKeyState> {
    const rows = await admin.$queryRaw<IKeyState[]>`
      SELECT revoked_by, revoke_reason, revoked_at FROM agent_keys WHERE id = ${id}::uuid`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error("key row not found");
    }
    return row;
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

  it("s4_app cannot SELECT agent_keys.key_hash", async () => {
    await seedBothWorkspaces();

    await expect(
      withWorkspace(app, contextA, (tx) => tx.$queryRaw`SELECT key_hash FROM agent_keys`),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) => tx.$queryRaw`SELECT * FROM agent_keys`),
    ).rejects.toThrow(PERMISSION_DENIED);

    const rows = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string; mode: string; key_prefix: string }[]>`
        SELECT id, workspace_id, agent_id, mode, key_prefix, expires_at, last_used_at,
          revoked_at, revoked_by, revoke_reason, created_by, created_at
        FROM agent_keys`,
    );
    expect(rows.map((row) => row.id)).toEqual([KEY_A]);
    expect(rows[0]?.key_prefix).toBe("vf_live_abcd");
  });

  it("s4_app cannot DELETE from agent_keys or agents", async () => {
    await seedBothWorkspaces();

    await expect(
      withWorkspace(app, contextA, (tx) => tx.$executeRaw`DELETE FROM agent_keys`),
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(
      withWorkspace(app, contextA, (tx) => tx.$executeRaw`DELETE FROM agents`),
    ).rejects.toThrow(PERMISSION_DENIED);
  });

  it("s4_app can DELETE agent_grants in its own workspace only", async () => {
    await seedBothWorkspaces();

    const deleted = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$executeRaw`DELETE FROM agent_grants`,
    );

    expect(deleted).toBe(1);
    const remaining = await admin.$queryRaw<{ id: string }[]>`SELECT id FROM agent_grants`;
    expect(remaining.map((row) => row.id)).toEqual([GRANT_B]);
  });

  describe("s4_app can update only the allowed columns", () => {
    const refusedAgentUpdates: readonly {
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        column: "name",
        run: (db) => db.$executeRaw`UPDATE agents SET name = 'renamed-bot'`,
      },
      {
        column: "workspace_id",
        run: (db) => db.$executeRaw`UPDATE agents SET workspace_id = ${WORKSPACE_B}::uuid`,
      },
      {
        column: "created_by",
        run: (db) => db.$executeRaw`UPDATE agents SET created_by = ${USER_B}::uuid`,
      },
    ];

    it.each(refusedAgentUpdates)("agents.$column is refused", async ({ run }) => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      await expect(withWorkspace(app, contextA, run)).rejects.toThrow(PERMISSION_DENIED);
    });

    it("agents description, status, max_calls_per_minute, archived_at, updated_at and version are allowed", async () => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      const updated = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agents
          SET description = 'Answers tickets', status = 'paused', max_calls_per_minute = 10,
            archived_at = now(), updated_at = now(), version = version + 1,
            updated_by = ${USER_A}::uuid
          WHERE id = ${AGENT_A}::uuid`,
      );

      expect(updated).toBe(1);
      const rows = await admin.$queryRaw<
        {
          description: string;
          status: string;
          max_calls_per_minute: number;
          version: number;
        }[]
      >`SELECT description, status, max_calls_per_minute, version FROM agents
        WHERE id = ${AGENT_A}::uuid`;
      expect(rows).toEqual([
        {
          description: "Answers tickets",
          status: "paused",
          max_calls_per_minute: 10,
          version: 2,
        },
      ]);
    });

    const refusedKeyUpdates: readonly {
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        column: "mode",
        run: (db) => db.$executeRaw`UPDATE agent_keys SET mode = 'test'`,
      },
      {
        column: "key_prefix",
        run: (db) => db.$executeRaw`UPDATE agent_keys SET key_prefix = 'vf_live_zzzz'`,
      },
      {
        column: "expires_at",
        run: (db) => db.$executeRaw`UPDATE agent_keys SET expires_at = now()`,
      },
    ];

    it.each(refusedKeyUpdates)("agent_keys.$column is refused", async ({ run }) => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A);

      await expect(withWorkspace(app, contextA, run)).rejects.toThrow(PERMISSION_DENIED);
    });

    it("agent_keys revoked_at, revoked_by and revoke_reason are allowed", async () => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A);

      const updated = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agent_keys
          SET revoked_at = now(), revoked_by = ${USER_A}::uuid, revoke_reason = 'compromised'
          WHERE id = ${KEY_A}::uuid`,
      );

      expect(updated).toBe(1);
    });

    const refusedGrantUpdates: readonly {
      column: string;
      run: (db: Queryable) => Promise<number>;
    }[] = [
      {
        column: "agent_id",
        run: (db) => db.$executeRaw`UPDATE agent_grants SET agent_id = ${AGENT_A2}::uuid`,
      },
      {
        column: "upstream_id",
        run: (db) => db.$executeRaw`UPDATE agent_grants SET upstream_id = ${UPSTREAM_A2}::uuid`,
      },
    ];

    it.each(refusedGrantUpdates)("agent_grants.$column is refused", async ({ run }) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);

      await expect(withWorkspace(app, contextA, run)).rejects.toThrow(PERMISSION_DENIED);
    });

    it("agent_grants tool_scope, allowed_tool_names, allowed_models, max_output_tokens and updated_at are allowed", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);

      const updated = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agent_grants
          SET tool_scope = 'listed', allowed_tool_names = ARRAY['search']::text[],
            allowed_models = ARRAY['gpt-4o']::text[], max_output_tokens = 500, updated_at = now()
          WHERE id = ${GRANT_A}::uuid`,
      );

      expect(updated).toBe(1);
    });
  });

  it("a revoked key cannot be updated again, and revoked_by must equal app.user_id", async () => {
    await insertAgent(admin, AGENT_A, WORKSPACE_A);
    await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A);

    await expect(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agent_keys
          SET revoked_at = now(), revoked_by = ${USER_B}::uuid, revoke_reason = 'other'
          WHERE id = ${KEY_A}::uuid`,
      ),
    ).rejects.toThrow(RLS_REFUSED);
    expect((await keyState(KEY_A)).revoked_at).toBeNull();

    const revoked = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$executeRaw`
        UPDATE agent_keys
        SET revoked_at = now(), revoked_by = ${USER_A}::uuid, revoke_reason = 'rotated'
        WHERE id = ${KEY_A}::uuid`,
    );
    expect(revoked).toBe(1);

    const again = await affectedOrZeroOnRls(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agent_keys
          SET revoked_at = now(), revoked_by = ${USER_A}::uuid, revoke_reason = 'compromised'
          WHERE id = ${KEY_A}::uuid`,
      ),
    );

    expect(again).toBe(0);
    const state = await keyState(KEY_A);
    expect(state.revoke_reason).toBe("rotated");
    expect(state.revoked_by).toBe(USER_A);
  });

  it("a key revoke in another workspace's context affects 0 rows", async () => {
    await insertAgent(admin, AGENT_B, WORKSPACE_B);
    await insertKey(admin, KEY_B, WORKSPACE_B, AGENT_B);

    const updated = await affectedOrZeroOnRls(
      withWorkspace(
        app,
        contextA,
        (tx) => tx.$executeRaw`
          UPDATE agent_keys
          SET revoked_at = now(), revoked_by = ${USER_A}::uuid, revoke_reason = 'other'
          WHERE id = ${KEY_B}::uuid`,
      ),
    );

    expect(updated).toBe(0);
    expect((await keyState(KEY_B)).revoked_at).toBeNull();
  });

  it("workspace A sees no agents, keys, grants of workspace B, and cannot insert into B", async () => {
    await seedBothWorkspaces();

    const agents = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agents`,
    );
    const keys = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agent_keys`,
    );
    const grants = await withWorkspace(
      app,
      contextA,
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agent_grants`,
    );

    expect(agents.map((row) => row.id)).toEqual([AGENT_A]);
    expect(keys.map((row) => row.id)).toEqual([KEY_A]);
    expect(grants.map((row) => row.id)).toEqual([GRANT_A]);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertAgent(tx, AGENT_A2, WORKSPACE_B, { name: "other-bot" }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertKey(tx, KEY_A2, WORKSPACE_B, AGENT_B, {
          keyHash: Buffer.alloc(32, 3),
        }),
      ),
    ).rejects.toThrow(RLS_REFUSED);
    await expect(
      withWorkspace(app, contextA, (tx) =>
        insertGrant(tx, GRANT_A2, WORKSPACE_B, AGENT_B, UPSTREAM_B),
      ),
    ).rejects.toThrow(RLS_REFUSED);
  });

  it("a key or grant whose agent belongs to another workspace fails the composite foreign key", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertAgent(admin, AGENT_B, WORKSPACE_B);

    await expect(insertKey(admin, KEY_A, WORKSPACE_A, AGENT_B)).rejects.toThrow(
      FOREIGN_KEY_VIOLATION,
    );
    await expect(insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_B, UPSTREAM_A)).rejects.toThrow(
      FOREIGN_KEY_VIOLATION,
    );
  });

  it("a grant whose upstream belongs to another workspace fails the composite foreign key", async () => {
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await insertAgent(admin, AGENT_A, WORKSPACE_A);

    await expect(insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_B)).rejects.toThrow(
      FOREIGN_KEY_VIOLATION,
    );
  });

  describe("without app.workspace_id every table returns no rows and every function raises", () => {
    it("the agent tables return no rows and refuse inserts", async () => {
      await seedBothWorkspaces();

      const agents = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agents`,
      );
      const keys = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agent_keys`,
      );
      const grants = await withUser(
        app,
        USER_A,
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM agent_grants`,
      );

      expect(agents).toEqual([]);
      expect(keys).toEqual([]);
      expect(grants).toEqual([]);
      await expect(
        withUser(app, USER_A, (tx) =>
          insertAgent(tx, AGENT_A2, WORKSPACE_A, { name: "other-bot" }),
        ),
      ).rejects.toThrow(RLS_REFUSED);
    });

    const functionCalls: readonly {
      name: string;
      run: (db: Queryable) => Promise<unknown>;
    }[] = [
      {
        name: "upstreams_lock_for_grant",
        run: (db) => db.$queryRaw`SELECT * FROM upstreams_lock_for_grant(${UPSTREAM_A}::uuid)`,
      },
      {
        name: "upstreams_grant_count",
        run: (db) => db.$queryRaw`SELECT upstreams_grant_count(${UPSTREAM_A}::uuid)`,
      },
      {
        name: "upstreams_granted_agents",
        run: (db) => db.$queryRaw`SELECT * FROM upstreams_granted_agents(${UPSTREAM_A}::uuid)`,
      },
      {
        name: "agents_grant_upstream_names",
        run: (db) => db.$queryRaw`SELECT * FROM agents_grant_upstream_names(${AGENT_A}::uuid)`,
      },
    ];

    it.each(functionCalls)("$name raises 42501", async ({ run }) => {
      await seedBothWorkspaces();

      await expect(withUser(app, USER_A, run)).rejects.toThrow(INSUFFICIENT_PRIVILEGE);
    });
  });

  describe("CHECKs refuse bad agent rows", () => {
    it.each([
      ["the shortest name", { name: "ab" }],
      ["the longest name", { name: "a".repeat(50) }],
      ["a 500 character description", { description: "d".repeat(500) }],
      ["a staging agent", { environment: "staging" }],
      ["a development agent", { environment: "development" }],
      ["a paused agent", { status: "paused" }],
      ["zero budgets", { dailyBudgetMicros: 0, sessionBudgetMicros: 0 }],
      ["the lowest loop limits", { maxIdenticalCalls: 2, loopWindowSeconds: 10 }],
      ["the highest loop limits", { maxIdenticalCalls: 20, loopWindowSeconds: 3600 }],
      ["the lowest call caps", { maxCallsPerMinute: 1, maxCallsPerDay: 1 }],
      ["the highest call caps", { maxCallsPerMinute: 100000, maxCallsPerDay: 10000000 }],
    ] as const)("accepts %s", async (_label, overrides) => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A, overrides);
    });

    const badAgents: readonly [string, Partial<IAgentRow>][] = [
      ["a name with an underscore", { name: "support_bot" }],
      ["a name with upper case", { name: "Support-bot" }],
      ["a name of one character", { name: "a" }],
      ["a name over 50 characters", { name: "a".repeat(51) }],
      ["a description over 500 characters", { description: "d".repeat(501) }],
      ["an unknown environment", { environment: "qa" }],
      ["an unknown status", { status: "deleted" }],
      ["a negative daily budget", { dailyBudgetMicros: -1 }],
      ["a negative session budget", { sessionBudgetMicros: -1 }],
      ["max_identical_calls 1", { maxIdenticalCalls: 1 }],
      ["max_identical_calls 21", { maxIdenticalCalls: 21 }],
      ["loop_window_seconds 9", { loopWindowSeconds: 9 }],
      ["loop_window_seconds 3601", { loopWindowSeconds: 3601 }],
      ["max_calls_per_minute 0", { maxCallsPerMinute: 0 }],
      ["max_calls_per_minute 100001", { maxCallsPerMinute: 100001 }],
      ["max_calls_per_day 0", { maxCallsPerDay: 0 }],
      ["max_calls_per_day 10000001", { maxCallsPerDay: 10000001 }],
    ];

    it.each(badAgents)("refuses %s", async (_label, overrides) => {
      await expect(insertAgent(admin, AGENT_A, WORKSPACE_A, overrides)).rejects.toThrow(
        CHECK_VIOLATION,
      );
    });
  });

  describe("CHECKs refuse bad key rows", () => {
    const afterCreate = (ms: number): Date => new Date(KEY_CREATED_AT.getTime() + ms);

    const goodKeys: readonly [string, Partial<IKeyRow>][] = [
      ["a live key", {}],
      ["a test key", { mode: "test", keyPrefix: "vf_test_abcd" }],
      ["an expiry of exactly 365 days", { expiresAt: afterCreate(365 * DAY_MS) }],
      ["an expiry one second after creation", { expiresAt: afterCreate(1000) }],
      [
        "a revoked key",
        {
          revokedAt: afterCreate(DAY_MS),
          revokedBy: USER_A,
          revokeReason: "unused",
        },
      ],
    ];

    it.each(goodKeys)("accepts %s", async (_label, overrides) => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A, overrides);
    });

    const badKeys: readonly [string, Partial<IKeyRow>][] = [
      ["a key_hash of 31 bytes", { keyHash: Buffer.alloc(31, 1) }],
      ["a key_hash of 33 bytes", { keyHash: Buffer.alloc(33, 1) }],
      ["an unknown mode", { mode: "staging", keyPrefix: "vf_staging_" }],
      ["a key_prefix of 11 characters", { keyPrefix: "vf_live_abc" }],
      ["a key_prefix of 13 characters", { keyPrefix: "vf_live_abcde" }],
      ["a live key with a test prefix", { mode: "live", keyPrefix: "vf_test_abcd" }],
      ["a test key with a live prefix", { mode: "test", keyPrefix: "vf_live_abcd" }],
      ["a key_prefix without the vf_ start", { keyPrefix: "xx_live_abcd" }],
      ["a revoke_reason outside the list", { revokedAt: KEY_CREATED_AT, revokeReason: "lost" }],
      ["revoked_at without a revoke_reason", { revokedAt: KEY_CREATED_AT }],
      ["a revoke_reason while revoked_at is null", { revokeReason: "rotated" }],
      ["an expiry equal to created_at", { expiresAt: KEY_CREATED_AT }],
      ["an expiry before created_at", { expiresAt: afterCreate(-1000) }],
      [
        "an expiry more than 365 days after created_at",
        { expiresAt: afterCreate(365 * DAY_MS + 2 * 60 * 1000) },
      ],
      [
        "a created_at in the future, which would move the expiry cap",
        { createdAt: new Date(Date.now() + 10 * DAY_MS), expiresAt: null },
      ],
    ];

    it.each(badKeys)("refuses %s", async (_label, overrides) => {
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      await expect(insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A, overrides)).rejects.toThrow(
        CHECK_VIOLATION,
      );
    });
  });

  describe("CHECKs refuse bad grant rows", () => {
    const names = (count: number): string[] =>
      Array.from({ length: count }, (_, i) => `tool-${String(i)}`);

    const goodGrants: readonly [string, Partial<IGrantRow>][] = [
      ["an all grant", {}],
      ["a listed grant", { toolScope: "listed", allowedToolNames: ["search"] }],
      ["a listed grant with 200 names", { toolScope: "listed", allowedToolNames: names(200) }],
      ["a grant with models", { allowedModels: ["gpt-4o"] }],
      ["max_output_tokens 1", { maxOutputTokens: 1 }],
      ["max_output_tokens 200000", { maxOutputTokens: 200000 }],
    ];

    it.each(goodGrants)("accepts %s", async (_label, overrides) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A, overrides);
    });

    const badGrants: readonly [string, Partial<IGrantRow>][] = [
      ["an unknown tool_scope", { toolScope: "some" }],
      ["a listed grant without names", { toolScope: "listed", allowedToolNames: [] }],
      ["an all grant with names", { toolScope: "all", allowedToolNames: ["search"] }],
      ["max_output_tokens 0", { maxOutputTokens: 0 }],
      ["max_output_tokens 200001", { maxOutputTokens: 200001 }],
      ["more than 200 tool names", { toolScope: "listed", allowedToolNames: names(201) }],
      ["a listed grant with NULL tool names", { toolScope: "listed", allowedToolNames: null }],
      ["an all grant with NULL tool names", { allowedToolNames: null }],
      ["NULL allowed_models", { allowedModels: null }],
    ];

    it.each(badGrants)("refuses %s", async (_label, overrides) => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);

      await expect(
        insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A, overrides),
      ).rejects.toThrow(CHECK_VIOLATION);
    });
  });

  it("the live agent name is unique per workspace and reusable after archive", async () => {
    await insertAgent(admin, AGENT_A, WORKSPACE_A);

    await expect(insertAgent(admin, AGENT_A2, WORKSPACE_A)).rejects.toThrow(UNIQUE_VIOLATION);

    await insertAgent(admin, AGENT_B, WORKSPACE_B);
    await admin.$executeRaw`UPDATE agents SET archived_at = now() WHERE id = ${AGENT_A}::uuid`;
    await insertAgent(admin, AGENT_A2, WORKSPACE_A);
  });

  it("the stored key hash is unique across all keys", async () => {
    await insertAgent(admin, AGENT_A, WORKSPACE_A);
    await insertAgent(admin, AGENT_B, WORKSPACE_B);
    await insertKey(admin, KEY_A, WORKSPACE_A, AGENT_A);

    await expect(insertKey(admin, KEY_A2, WORKSPACE_A, AGENT_A)).rejects.toThrow(UNIQUE_VIOLATION);
    await expect(insertKey(admin, KEY_B, WORKSPACE_B, AGENT_B)).rejects.toThrow(UNIQUE_VIOLATION);
  });

  it("an agent has one grant per upstream", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A, {
      name: "remote-two",
    });
    await insertAgent(admin, AGENT_A, WORKSPACE_A);
    await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);

    await expect(insertGrant(admin, GRANT_A2, WORKSPACE_A, AGENT_A, UPSTREAM_A)).rejects.toThrow(
      UNIQUE_VIOLATION,
    );

    await insertGrant(admin, GRANT_A2, WORKSPACE_A, AGENT_A, UPSTREAM_A2);
  });

  it("deleting an agent cascades to its grants", async () => {
    await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
    await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);
    await insertAgent(admin, AGENT_A, WORKSPACE_A);
    await insertAgent(admin, AGENT_B, WORKSPACE_B);
    await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
    await insertGrant(admin, GRANT_B, WORKSPACE_B, AGENT_B, UPSTREAM_B);

    await admin.$executeRaw`DELETE FROM agents WHERE id = ${AGENT_A}::uuid`;

    const grants = await admin.$queryRaw<{ id: string }[]>`SELECT id FROM agent_grants`;
    expect(grants.map((row) => row.id)).toEqual([GRANT_B]);
  });

  describe("cross-module functions", () => {
    const LLM_UPSTREAM = rowId(103);
    const ARCHIVED_UPSTREAM = rowId(104);

    interface IKindAndName {
      kind: string;
      name: string;
    }

    function lockForGrant(upstreamId: string): Promise<IKindAndName[]> {
      return withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw<IKindAndName[]>`
          SELECT kind, name FROM upstreams_lock_for_grant(${upstreamId}::uuid)`,
      );
    }

    function grantCount(upstreamId: string): Promise<{ count: number }[]> {
      return withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw<{ count: number }[]>`
          SELECT upstreams_grant_count(${upstreamId}::uuid) AS count`,
      );
    }

    it("upstreams_lock_for_grant returns the kind and name of a live upstream", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertUpstream(admin, LLM_UPSTREAM, WORKSPACE_A, LLM_PROVIDER);

      expect(await lockForGrant(UPSTREAM_A)).toEqual([{ kind: "mcp_remote", name: "remote-one" }]);
      expect(await lockForGrant(LLM_UPSTREAM)).toEqual([{ kind: "llm_provider", name: "llm-one" }]);
    });

    it("upstreams_lock_for_grant returns no row for a missing, archived or foreign upstream", async () => {
      await insertUpstream(admin, ARCHIVED_UPSTREAM, WORKSPACE_A);
      await admin.$executeRaw`
        UPDATE upstreams SET archived_at = now() WHERE id = ${ARCHIVED_UPSTREAM}::uuid`;
      await insertUpstream(admin, UPSTREAM_B, WORKSPACE_B);

      expect(await lockForGrant(rowId(999))).toEqual([]);
      expect(await lockForGrant(ARCHIVED_UPSTREAM)).toEqual([]);
      expect(await lockForGrant(UPSTREAM_B)).toEqual([]);
    });

    it("upstreams_grant_count counts only the grants of non-archived agents", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A2, WORKSPACE_A, { name: "archived-bot" });
      await admin.$executeRaw`UPDATE agents SET archived_at = now() WHERE id = ${AGENT_A2}::uuid`;
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
      await insertGrant(admin, GRANT_A2, WORKSPACE_A, AGENT_A2, UPSTREAM_A);

      expect(await grantCount(UPSTREAM_A)).toEqual([{ count: 1 }]);
    });

    it("upstreams_grant_count is 0 when every granted agent is archived", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
      await admin.$executeRaw`UPDATE agents SET archived_at = now() WHERE id = ${AGENT_A}::uuid`;

      expect(await grantCount(UPSTREAM_A)).toEqual([{ count: 0 }]);
    });

    it("an index serves listing all of an agent's keys, revoked ones included", async () => {
      const rows = await admin.$queryRaw<{ indexdef: string }[]>`
        SELECT indexdef FROM pg_indexes
        WHERE tablename = 'agent_keys' AND indexname = 'ix_agent_keys__workspace_id__agent_id'`;

      expect(rows).toHaveLength(1);
      expect(rows[0]?.indexdef).toContain("(workspace_id, agent_id)");
      expect(rows[0]?.indexdef).not.toContain("WHERE");
    });

    it("upstreams_grant_count is 0 for an upstream of another workspace", async () => {
      await seedBothWorkspaces();

      expect(await grantCount(UPSTREAM_B)).toEqual([{ count: 0 }]);
    });

    it("upstreams_granted_agents lists non-archived agents ordered by name", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      await insertAgent(admin, AGENT_A, WORKSPACE_A, { name: "zeta-bot" });
      await insertAgent(admin, AGENT_A2, WORKSPACE_A, { name: "alpha-bot" });
      await insertAgent(admin, AGENT_B, WORKSPACE_A, { name: "archived-bot" });
      await admin.$executeRaw`UPDATE agents SET archived_at = now() WHERE id = ${AGENT_B}::uuid`;
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
      await insertGrant(admin, GRANT_A2, WORKSPACE_A, AGENT_A2, UPSTREAM_A);
      await insertGrant(admin, GRANT_B, WORKSPACE_A, AGENT_B, UPSTREAM_A);

      const rows = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw<{ agent_id: string; agent_name: string }[]>`
          SELECT agent_id, agent_name FROM upstreams_granted_agents(${UPSTREAM_A}::uuid)`,
      );

      expect(rows).toEqual([
        { agent_id: AGENT_A2, agent_name: "alpha-bot" },
        { agent_id: AGENT_A, agent_name: "zeta-bot" },
      ]);
    });

    it("agents_grant_upstream_names lists the agent's grants ordered by upstream name", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A, {
        name: "zulu-one",
      });
      await insertUpstream(admin, UPSTREAM_A2, WORKSPACE_A, {
        name: "alpha-one",
      });
      await insertUpstream(admin, LLM_UPSTREAM, WORKSPACE_A, {
        ...LLM_PROVIDER,
        name: "mid-one",
      });
      await insertAgent(admin, AGENT_A, WORKSPACE_A);
      await insertGrant(admin, GRANT_A, WORKSPACE_A, AGENT_A, UPSTREAM_A);
      await insertGrant(admin, GRANT_A2, WORKSPACE_A, AGENT_A, UPSTREAM_A2);

      const rows = await withWorkspace(
        app,
        contextA,
        (tx) => tx.$queryRaw<{ upstream_id: string; upstream_name: string }[]>`
          SELECT upstream_id, upstream_name FROM agents_grant_upstream_names(${AGENT_A}::uuid)`,
      );

      expect(rows).toEqual([
        { upstream_id: UPSTREAM_A2, upstream_name: "alpha-one" },
        { upstream_id: UPSTREAM_A, upstream_name: "zulu-one" },
      ]);
    });

    const signatures = [
      "upstreams_lock_for_grant(uuid)",
      "upstreams_grant_count(uuid)",
      "upstreams_granted_agents(uuid)",
      "agents_grant_upstream_names(uuid)",
    ];

    it.each(signatures)("the functions are not executable by PUBLIC: %s", async (signature) => {
      const name = signature.slice(0, signature.indexOf("("));

      const publicGrants = await admin.$queryRaw<{ grantee: number }[]>`
        SELECT a.grantee::int AS grantee
        FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.proname = ${name} AND a.privilege_type = 'EXECUTE' AND a.grantee = 0`;
      const appCanExecute = await admin.$queryRaw<{ ok: boolean }[]>`
        SELECT has_function_privilege('s4_app', ${signature}::text, 'EXECUTE') AS ok`;

      expect(publicGrants).toEqual([]);
      expect(appCanExecute).toEqual([{ ok: true }]);
    });

    it.each(signatures)(
      "the function is SECURITY INVOKER with a pinned search_path: %s",
      async (signature) => {
        const name = signature.slice(0, signature.indexOf("("));

        const definition = await admin.$queryRaw<{ definer: boolean; config: string[] | null }[]>`
          SELECT prosecdef AS definer, proconfig AS config FROM pg_proc WHERE proname = ${name}`;

        expect(definition).toHaveLength(1);
        expect(definition[0]?.definer).toBe(false);
        expect(
          (definition[0]?.config ?? []).some((entry) => entry.startsWith("search_path=")),
        ).toBe(true);
      },
    );

    it("upstreams_lock_for_grant holds the upstream row so an archive's FOR UPDATE NOWAIT fails", async () => {
      await insertUpstream(admin, UPSTREAM_A, WORKSPACE_A);
      const holder = connect(requireUrl(urls, "s4_app"));
      const contender = connect(requireUrl(urls, "s4_app"));
      let markLocked: () => void = () => undefined;
      const locked = new Promise<void>((resolve) => {
        markLocked = resolve;
      });
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const lockRow = (): Promise<{ id: string }[]> =>
        withWorkspace(
          contender,
          contextA,
          (tx) => tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM upstreams WHERE id = ${UPSTREAM_A}::uuid FOR UPDATE NOWAIT`,
        );

      const holding = withWorkspace(holder, contextA, async (tx) => {
        await tx.$queryRaw`SELECT * FROM upstreams_lock_for_grant(${UPSTREAM_A}::uuid)`;
        markLocked();
        await released;
      });

      try {
        await Promise.race([locked, holding]);
        await expect(lockRow()).rejects.toThrow(LOCK_NOT_AVAILABLE);
      } finally {
        release();
        await holding;
      }

      expect((await lockRow()).map((row) => row.id)).toEqual([UPSTREAM_A]);
    });
  });
});
