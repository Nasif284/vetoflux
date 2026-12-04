// Integration tests for spec s4-sign-in step 18: the first S4 migration (identity tables, RLS,
// SECURITY DEFINER lookups, grants). They apply the real migrations with `prisma migrate deploy`
// to a throwaway Postgres, then check the result as the logins production will use.
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPostgres, type PostgresLogin, type StartedPostgres } from "@vetoflux/testkit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);

const CONTROL_PLANE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const PRISMA_BIN = fileURLToPath(new URL("../../node_modules/.bin/prisma", import.meta.url));

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REFRESH_A = "a1111111-1111-4111-8111-111111111111";
const REFRESH_B = "b1111111-1111-4111-8111-111111111111";
const ACTION_A = "a2222222-2222-4222-8222-222222222222";
const ACTION_B = "b2222222-2222-4222-8222-222222222222";
const EXTERNAL_A = "a3333333-3333-4333-8333-333333333333";
const EXTERNAL_B = "b3333333-3333-4333-8333-333333333333";

const EMAIL_A = "user-a@example.com";
const EMAIL_B = "user-b@example.com";

const IDENTITY_TABLES = [
  "users",
  "user_external_logins",
  "refresh_tokens",
  "user_action_tokens",
] as const;
const ALL_TABLES = [...IDENTITY_TABLES, "email_outbox"] as const;

/** The column that ties a row to its user: `id` on users, `user_id` on the others. */
const OWNER_COLUMN: Record<(typeof IDENTITY_TABLES)[number], string> = {
  users: "id",
  user_external_logins: "user_id",
  refresh_tokens: "user_id",
  user_action_tokens: "user_id",
};

let pg: StartedPostgres;
let appLogin: PostgresLogin;
let outsiderLogin: PostgresLogin;

function newPassword(): string {
  return randomBytes(24).toString("hex");
}

/** A 32-byte value as a bytea SQL expression, different for each label. */
function hashSql(label: string): string {
  return `decode(md5('${label}') || md5('${label}-2'), 'hex')`;
}

/** psql may print command tags before the result; the answer is always the last line. */
function lastLine(output: string): string {
  return output.split("\n").pop() ?? "";
}

async function asSuperuser(sql: string): Promise<string> {
  return lastLine(await pg.query(sql));
}

async function asApp(sql: string): Promise<string> {
  return lastLine(await pg.queryAs(appLogin, sql));
}

/** Runs SQL as s4_app with app.user_id set for this one transaction, like `withUser`. */
async function asAppForUser(userId: string, sql: string): Promise<string> {
  return asApp(`SELECT set_config('app.user_id', '${userId}', true); ${sql}`);
}

async function asOutsider(sql: string): Promise<string> {
  return lastLine(await pg.queryAs(outsiderLogin, sql));
}

function insertUserSql(
  id: string,
  email: string,
  options: { displayNameSql?: string; failedLoginCount?: number } = {},
): string {
  const displayName = options.displayNameSql ?? "'Some User'";
  const failed = options.failedLoginCount ?? 0;
  return (
    `INSERT INTO users (id, email, display_name, security_stamp, failed_login_count, created_at, updated_at) ` +
    `VALUES ('${id}', '${email}', ${displayName}, 'stamp', ${String(failed)}, now(), now())`
  );
}

function insertRefreshTokenSql(
  id: string,
  userId: string,
  hashLabel: string,
  userAgentSql = "NULL",
): string {
  return (
    `INSERT INTO refresh_tokens (id, user_id, token_hash, family_id, expires_at, user_agent, created_at) ` +
    `VALUES ('${id}', '${userId}', ${hashSql(hashLabel)}, '${randomUUID()}', now() + interval '14 days', ${userAgentSql}, now())`
  );
}

function insertActionTokenSql(
  id: string,
  userId: string,
  purpose: string,
  hashLabel: string,
): string {
  return (
    `INSERT INTO user_action_tokens (id, user_id, purpose, token_hash, expires_at, created_at) ` +
    `VALUES ('${id}', '${userId}', '${purpose}', ${hashSql(hashLabel)}, now() + interval '1 day', now())`
  );
}

function insertExternalLoginSql(id: string, userId: string, providerUserId: string): string {
  return (
    `INSERT INTO user_external_logins (id, user_id, provider, provider_user_id, created_at) ` +
    `VALUES ('${id}', '${userId}', 'google', '${providerUserId}', now())`
  );
}

function insertOutboxSql(workspaceIdSql: string): string {
  return (
    `INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc, created_at) ` +
    `VALUES ('${randomUUID()}', ${workspaceIdSql}, 'someone@example.com', 'email_verify', '\\x01'::bytea, now())`
  );
}

beforeAll(async () => {
  pg = await startPostgres();

  const migratorLogin: PostgresLogin = { username: "s4_migrator", password: newPassword() };
  appLogin = { username: "s4_app", password: newPassword() };
  outsiderLogin = { username: "outsider", password: newPassword() };

  // Mirrors docker/postgres/init/02-s4-logins.sh. Migrations never create logins.
  await pg.query(`CREATE ROLE s4_migrator LOGIN CREATEDB PASSWORD '${migratorLogin.password}'`);
  await pg.query(
    `CREATE ROLE s4_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${appLogin.password}'`,
  );
  // A login that is granted nothing, to prove PUBLIC has no rights on the tables or functions.
  await pg.query(`CREATE ROLE outsider LOGIN PASSWORD '${outsiderLogin.password}'`);
  await pg.query(`ALTER DATABASE "${pg.database}" OWNER TO s4_migrator`);

  // Apply the migrations exactly as production will: the Prisma CLI, as s4_migrator.
  const url = new URL(`postgresql://${pg.host}`);
  url.port = String(pg.port);
  url.username = migratorLogin.username;
  url.password = migratorLogin.password;
  url.pathname = `/${pg.database}`;
  // An argument list, no shell. If this rejects, the whole file fails: nothing else can be tested.
  await execFileAsync(PRISMA_BIN, ["migrate", "deploy"], {
    cwd: CONTROL_PLANE_DIR,
    env: { ...process.env, S4_MIGRATOR_DATABASE_URL: url.toString() },
  });

  // Seed as the superuser, which bypasses RLS.
  await pg.query(
    [
      insertUserSql(USER_A, EMAIL_A, { displayNameSql: "'User A'" }),
      insertUserSql(USER_B, EMAIL_B, { displayNameSql: "'User B'" }),
      insertRefreshTokenSql(REFRESH_A, USER_A, "refresh-a"),
      insertRefreshTokenSql(REFRESH_B, USER_B, "refresh-b"),
      insertActionTokenSql(ACTION_A, USER_A, "email_verify", "action-a"),
      insertActionTokenSql(ACTION_B, USER_B, "email_verify", "action-b"),
      insertExternalLoginSql(EXTERNAL_A, USER_A, "google-a"),
      insertExternalLoginSql(EXTERNAL_B, USER_B, "google-b"),
    ].join("; "),
  );
});

afterAll(async () => {
  await pg.stop();
});

describe("schema shape", () => {
  it("creates exactly the five identity tables and the citext extension", async () => {
    expect(
      await asSuperuser(
        `SELECT string_agg(tablename, ',' ORDER BY tablename) FROM pg_tables ` +
          `WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
      ),
    ).toBe("email_outbox,refresh_tokens,user_action_tokens,user_external_logins,users");
    expect(await asSuperuser(`SELECT count(*) FROM pg_extension WHERE extname = 'citext'`)).toBe(
      "1",
    );
  });

  it.each([
    ["users", "email", "citext"],
    ["email_outbox", "to_email", "citext"],
    ["refresh_tokens", "ip", "inet"],
    ["user_action_tokens", "requested_ip", "inet"],
    ["refresh_tokens", "token_hash", "bytea"],
    ["user_action_tokens", "token_hash", "bytea"],
    ["email_outbox", "payload_enc", "bytea"],
    ["users", "totp_secret_enc", "bytea"],
  ])("%s.%s has type %s", async (table, column, type) => {
    expect(
      await asSuperuser(
        `SELECT format_type(atttypid, atttypmod) FROM pg_attribute ` +
          `WHERE attrelid = 'public.${table}'::regclass AND attname = '${column}'`,
      ),
    ).toBe(type);
  });

  it("stores every *_at column as timestamp with time zone", async () => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid ` +
          `WHERE c.relname IN ('users','user_external_logins','refresh_tokens','user_action_tokens','email_outbox') ` +
          `AND c.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped ` +
          `AND a.attname LIKE '%\\_at' AND format_type(a.atttypid, a.atttypmod) <> 'timestamp with time zone'`,
      ),
    ).toBe("0");
  });
});

describe("ownership and roles", () => {
  it("makes s4_migrator the owner of all five tables", async () => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner = 's4_migrator' ` +
          `AND tablename IN ('users','user_external_logins','refresh_tokens','user_action_tokens','email_outbox')`,
      ),
    ).toBe("5");
  });

  // A table owner can switch row-level security off, so the running login must own nothing.
  it("makes s4_app the owner of no relation or function", async () => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = 's4_app'`,
      ),
    ).toBe("0");
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE r.rolname = 's4_app'`,
      ),
    ).toBe("0");
  });

  it("enables and forces row level security on all five tables", async () => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace ` +
          `AND relname IN ('users','user_external_logins','refresh_tokens','user_action_tokens','email_outbox') ` +
          `AND relrowsecurity AND relforcerowsecurity`,
      ),
    ).toBe("5");
  });

  it("does not let s4_app switch to s4_migrator", async () => {
    await expect(asApp("SET ROLE s4_migrator")).rejects.toThrow(/permission denied to set role/);
  });

  // Postgres must refuse, not quietly return rows, when a non-bypass login turns RLS off.
  it("does not let s4_app bypass row level security with row_security = off", async () => {
    await expect(asApp("SET row_security = off; SELECT count(*) FROM users")).rejects.toThrow(
      /row-level security/,
    );
  });

  it("gives s4_app no privileges on _prisma_migrations", async () => {
    expect(
      await asSuperuser(
        `SELECT has_table_privilege('s4_app', 'public._prisma_migrations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')`,
      ),
    ).toBe("f");
  });
});

describe("grants", () => {
  it.each(IDENTITY_TABLES)(
    "gives s4_app SELECT, INSERT and UPDATE on %s, nothing more",
    async (table) => {
      for (const privilege of ["SELECT", "INSERT", "UPDATE"]) {
        expect(
          await asSuperuser(
            `SELECT has_table_privilege('s4_app', 'public.${table}', '${privilege}')`,
          ),
        ).toBe("t");
      }
      for (const privilege of ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        expect(
          await asSuperuser(
            `SELECT has_table_privilege('s4_app', 'public.${table}', '${privilege}')`,
          ),
        ).toBe("f");
      }
    },
  );

  it("refuses a DELETE of its own row by s4_app", async () => {
    await expect(asAppForUser(USER_A, `DELETE FROM users WHERE id = '${USER_A}'`)).rejects.toThrow(
      /permission denied for table users/,
    );
  });

  it.each(ALL_TABLES)("gives a login with no grants no rights on %s", async (table) => {
    expect(
      await asSuperuser(
        `SELECT has_table_privilege('outsider', 'public.${table}', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')`,
      ),
    ).toBe("f");
    await expect(asOutsider(`SELECT count(*) FROM ${table}`)).rejects.toThrow(/permission denied/);
  });
});

describe("row level security on identity tables", () => {
  it.each(IDENTITY_TABLES)("has policy own_identity on %s", async (table) => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_policies WHERE tablename = '${table}' AND policyname = 'own_identity'`,
      ),
    ).toBe("1");
  });

  // Spec 11 #1: no user context means zero rows, not an error and not every row.
  it.each(IDENTITY_TABLES)("shows s4_app no %s rows when app.user_id is not set", async (table) => {
    expect(await asApp(`SELECT count(*) FROM ${table}`)).toBe("0");
  });

  // set_config(..., true) must not leak into the next statement of the same session.
  it.each(IDENTITY_TABLES)(
    "shows no %s rows after the transaction that set app.user_id has ended",
    async (table) => {
      expect(
        await asApp(
          `BEGIN; SELECT set_config('app.user_id', '${USER_A}', true); COMMIT; SELECT count(*) FROM ${table}`,
        ),
      ).toBe("0");
    },
  );

  // Spec 11 #2.
  it.each(IDENTITY_TABLES)("shows user A only A's rows in %s", async (table) => {
    const column = OWNER_COLUMN[table];
    expect(
      await asAppForUser(USER_A, `SELECT string_agg(DISTINCT ${column}::text, ',') FROM ${table}`),
    ).toBe(USER_A);
    expect(await asAppForUser(USER_A, `SELECT count(*) FROM ${table}`)).toBe("1");
    expect(
      await asAppForUser(USER_A, `SELECT count(*) FROM ${table} WHERE ${column} = '${USER_B}'`),
    ).toBe("0");
  });

  it("lets user A update A's own user row", async () => {
    await asAppForUser(
      USER_A,
      `UPDATE users SET failed_login_count = 1, updated_at = now() WHERE id = '${USER_A}'`,
    );
    expect(await asSuperuser(`SELECT failed_login_count FROM users WHERE id = '${USER_A}'`)).toBe(
      "1",
    );
    await asSuperuser(`UPDATE users SET failed_login_count = 0 WHERE id = '${USER_A}'`);
  });

  it("does not let user A update user B's row", async () => {
    await asAppForUser(USER_A, `UPDATE users SET display_name = 'x' WHERE id = '${USER_B}'`);
    expect(await asSuperuser(`SELECT display_name FROM users WHERE id = '${USER_B}'`)).toBe(
      "User B",
    );
  });

  it("does not let user A revoke user B's refresh token", async () => {
    await asAppForUser(
      USER_A,
      `UPDATE refresh_tokens SET revoked_at = now() WHERE id = '${REFRESH_B}'`,
    );
    expect(
      await asSuperuser(`SELECT revoked_at IS NULL FROM refresh_tokens WHERE id = '${REFRESH_B}'`),
    ).toBe("t");
  });

  it("does not let user A insert a refresh token for user B", async () => {
    await expect(
      asAppForUser(USER_A, insertRefreshTokenSql(randomUUID(), USER_B, "evil-refresh")),
    ).rejects.toThrow(/row-level security/);
  });

  it("does not let user A insert an action token for user B", async () => {
    await expect(
      asAppForUser(
        USER_A,
        insertActionTokenSql(randomUUID(), USER_B, "password_reset", "evil-action"),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("does not let user A insert a user row with another id", async () => {
    await expect(
      asAppForUser(USER_A, insertUserSql(randomUUID(), "evil@example.com")),
    ).rejects.toThrow(/row-level security/);
  });

  it("lets user A insert A's own refresh token (rolled back)", async () => {
    await asApp(
      `BEGIN; SELECT set_config('app.user_id', '${USER_A}', true); ` +
        `${insertRefreshTokenSql(randomUUID(), USER_A, "own-refresh")}; ROLLBACK`,
    );
  });
});

describe("email_outbox", () => {
  it("lets s4_app insert a row with no workspace", async () => {
    await asApp(insertOutboxSql("NULL"));
  });

  it("refuses an insert that names a workspace", async () => {
    await expect(asApp(insertOutboxSql(`'${randomUUID()}'`))).rejects.toThrow(/row-level security/);
  });

  it("refuses SELECT, UPDATE and DELETE by s4_app", async () => {
    await expect(asApp("SELECT count(*) FROM email_outbox")).rejects.toThrow(/permission denied/);
    await expect(asApp("UPDATE email_outbox SET attempts = 1")).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp("DELETE FROM email_outbox")).rejects.toThrow(/permission denied/);
  });

  // RETURNING needs SELECT. This is why the step 19 adapter inserts without RETURNING.
  it("refuses INSERT ... RETURNING for s4_app", async () => {
    await expect(asApp(`${insertOutboxSql("NULL")} RETURNING id`)).rejects.toThrow(
      /permission denied for table email_outbox/,
    );
  });

  it("defaults status to queued and attempts to 0", async () => {
    const id = randomUUID();
    await asSuperuser(
      `INSERT INTO email_outbox (id, to_email, template, payload_enc, created_at) ` +
        `VALUES ('${id}', 'default@example.com', 'invite', '\\x01'::bytea, now())`,
    );
    expect(
      await asSuperuser(`SELECT status || ',' || attempts FROM email_outbox WHERE id = '${id}'`),
    ).toBe("queued,0");
  });

  it("has no foreign key on workspace_id yet", async () => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.email_outbox'::regclass AND contype = 'f'`,
      ),
    ).toBe("0");
  });
});

describe("SECURITY DEFINER lookups", () => {
  const FUNCTIONS = [
    ["auth_find_user_for_login", "p_email citext", "TABLE(user_id uuid)"],
    ["auth_find_refresh_token", "p_token_hash bytea", "TABLE(token_id uuid, user_id uuid)"],
    [
      "auth_find_action_token",
      "p_token_hash bytea, p_purpose text",
      "TABLE(token_id uuid, user_id uuid)",
    ],
  ] as const;

  // Spec 11 #4: each function returns only the columns its use case needs.
  it.each(FUNCTIONS)(
    "%s has the exact signature and result columns",
    async (name, args, result) => {
      const catalog = `FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '${name}'`;
      expect(await asSuperuser(`SELECT count(*) ${catalog}`)).toBe("1");
      expect(await asSuperuser(`SELECT pg_get_function_identity_arguments(p.oid) ${catalog}`)).toBe(
        args,
      );
      expect(await asSuperuser(`SELECT pg_get_function_result(p.oid) ${catalog}`)).toBe(result);
    },
  );

  it("does not define auth_find_external_login yet", async () => {
    expect(
      await asSuperuser(`SELECT count(*) FROM pg_proc WHERE proname = 'auth_find_external_login'`),
    ).toBe("0");
  });

  it.each(FUNCTIONS)(
    "%s is SECURITY DEFINER with a pinned search_path, owned by s4_migrator",
    async (name) => {
      const row = await asSuperuser(
        `SELECT p.prosecdef::text || '|' || array_to_string(p.proconfig, ';') || '|' || r.rolname ` +
          `FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner ` +
          `WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '${name}'`,
      );
      expect(row).toMatch(/^true\|.*search_path=pg_catalog.*\|s4_migrator$/);
    },
  );

  // PUBLIC EXECUTE must be revoked: these run with the owner's rights.
  it.each(FUNCTIONS)(
    "%s is executable by s4_app but not by a login with no grants",
    async (name) => {
      expect(
        await asSuperuser(
          `SELECT has_function_privilege('outsider', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = '${name}'`,
        ),
      ).toBe("f");
      expect(
        await asSuperuser(
          `SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE') FROM pg_proc p WHERE p.proname = '${name}'`,
        ),
      ).toBe("t");
    },
  );

  it("refuses an outsider calling auth_find_user_for_login", async () => {
    await expect(
      asOutsider(`SELECT count(*) FROM auth_find_user_for_login('${EMAIL_A}')`),
    ).rejects.toThrow(/permission denied for function/);
  });

  it("finds a user by email, ignoring case, with app.user_id not set", async () => {
    expect(
      await asApp(`SELECT user_id FROM auth_find_user_for_login('USER-A@EXAMPLE.COM'::citext)`),
    ).toBe(USER_A);
  });

  it("finds nothing for an unknown email", async () => {
    expect(
      await asApp(`SELECT count(*) FROM auth_find_user_for_login('nobody@example.com'::citext)`),
    ).toBe("0");
  });

  it("finds a refresh token by hash and returns its id and user", async () => {
    expect(
      await asApp(
        `SELECT token_id::text || ',' || user_id::text FROM auth_find_refresh_token(${hashSql("refresh-b")})`,
      ),
    ).toBe(`${REFRESH_B},${USER_B}`);
  });

  it("finds nothing for an unknown refresh token hash", async () => {
    expect(
      await asApp(`SELECT count(*) FROM auth_find_refresh_token(${hashSql("no-such-token")})`),
    ).toBe("0");
  });

  it("finds an action token by hash and purpose", async () => {
    expect(
      await asApp(
        `SELECT token_id::text || ',' || user_id::text FROM auth_find_action_token(${hashSql("action-a")}, 'email_verify')`,
      ),
    ).toBe(`${ACTION_A},${USER_A}`);
  });

  // A reset link must not work as a verify link, and the other way round.
  it("finds nothing when the hash is right but the purpose is wrong", async () => {
    expect(
      await asApp(
        `SELECT count(*) FROM auth_find_action_token(${hashSql("action-a")}, 'password_reset')`,
      ),
    ).toBe("0");
  });

  it("has policy definer_lookup (SELECT, s4_migrator only) on users, refresh_tokens and user_action_tokens", async () => {
    expect(
      await asSuperuser(
        `SELECT string_agg(tablename || ':' || cmd || ':' || roles::text, ' ' ORDER BY tablename) ` +
          `FROM pg_policies WHERE policyname = 'definer_lookup'`,
      ),
    ).toBe(
      "refresh_tokens:SELECT:{s4_migrator} user_action_tokens:SELECT:{s4_migrator} users:SELECT:{s4_migrator}",
    );
  });
});

describe("constraints", () => {
  it("rejects an email that differs only in case (uq_users__email)", async () => {
    await expect(asSuperuser(insertUserSql(randomUUID(), "User-A@Example.com"))).rejects.toThrow(
      /unique constraint "uq_users__email"/,
    );
  });

  it("rejects a duplicate refresh token hash", async () => {
    await expect(
      asSuperuser(insertRefreshTokenSql(randomUUID(), USER_A, "refresh-a")),
    ).rejects.toThrow(/unique constraint "uq_refresh_tokens__token_hash"/);
  });

  it("rejects a duplicate action token hash", async () => {
    await expect(
      asSuperuser(insertActionTokenSql(randomUUID(), USER_A, "password_reset", "action-a")),
    ).rejects.toThrow(/unique constraint "uq_user_action_tokens__token_hash"/);
  });

  it("rejects one Google account linked to two users", async () => {
    await expect(
      asSuperuser(insertExternalLoginSql(randomUUID(), USER_B, "google-a")),
    ).rejects.toThrow(/unique constraint "uq_user_external_logins__provider__provider_user_id"/);
  });

  it("accepts a 100 character display name and a 500 character user agent", async () => {
    await asSuperuser(
      insertUserSql(randomUUID(), "boundary@example.com", { displayNameSql: "repeat('x', 100)" }),
    );
    await asSuperuser(
      insertRefreshTokenSql(randomUUID(), USER_A, "boundary-refresh", "repeat('x', 500)"),
    );
  });

  const BAD_ROWS: readonly (readonly [string, string])[] = [
    [
      "ck_users__display_name_length",
      insertUserSql(randomUUID(), "empty-name@example.com", { displayNameSql: "''" }),
    ],
    [
      "ck_users__display_name_length",
      insertUserSql(randomUUID(), "long-name@example.com", { displayNameSql: "repeat('x', 101)" }),
    ],
    [
      "ck_users__failed_login_count",
      insertUserSql(randomUUID(), "negative@example.com", { failedLoginCount: -1 }),
    ],
    [
      "ck_user_external_logins__provider",
      `INSERT INTO user_external_logins (id, user_id, provider, provider_user_id, created_at) ` +
        `VALUES ('${randomUUID()}', '${USER_A}', 'github', 'gh-1', now())`,
    ],
    [
      "ck_refresh_tokens__user_agent_length",
      insertRefreshTokenSql(randomUUID(), USER_A, "long-agent", "repeat('x', 501)"),
    ],
    [
      "ck_user_action_tokens__purpose",
      insertActionTokenSql(randomUUID(), USER_A, "login", "bad-purpose"),
    ],
    [
      "ck_email_outbox__template",
      `INSERT INTO email_outbox (id, to_email, template, payload_enc, created_at) ` +
        `VALUES ('${randomUUID()}', 'a@example.com', 'newsletter', '\\x01'::bytea, now())`,
    ],
    [
      "ck_email_outbox__status",
      `INSERT INTO email_outbox (id, to_email, template, payload_enc, status, created_at) ` +
        `VALUES ('${randomUUID()}', 'a@example.com', 'invite', '\\x01'::bytea, 'pending', now())`,
    ],
  ];

  it.each(BAD_ROWS)("enforces %s", async (constraint, sql) => {
    await expect(asSuperuser(sql)).rejects.toThrow(
      new RegExp(`violates check constraint "${constraint}"`),
    );
    expect(
      await asSuperuser(`SELECT count(*) FROM pg_constraint WHERE conname = '${constraint}'`),
    ).toBe("1");
  });
});

describe("indexes and foreign keys", () => {
  it.each([
    "uq_users__email",
    "uq_refresh_tokens__token_hash",
    "uq_user_action_tokens__token_hash",
    "uq_user_external_logins__provider__provider_user_id",
    "ix_user_external_logins__user_id",
    "ix_refresh_tokens__family_id",
    "ix_refresh_tokens__expires_at",
    "ix_refresh_tokens__user_id",
    "ix_refresh_tokens__replaced_by_id",
    "ix_user_action_tokens__user_id__purpose__created_at",
    "ix_email_outbox__status__created_at",
  ])("has index %s", async (name) => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname = '${name}'`,
      ),
    ).toBe("1");
  });

  it.each([
    "fk_user_external_logins__user_id",
    "fk_refresh_tokens__user_id",
    "fk_refresh_tokens__replaced_by_id",
    "fk_user_action_tokens__user_id",
  ])("has foreign key %s", async (name) => {
    expect(
      await asSuperuser(
        `SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conname = '${name}'`,
      ),
    ).toBe("1");
  });

  it("deletes a user's tokens and external logins with the user", async () => {
    const userId = randomUUID();
    await asSuperuser(
      [
        insertUserSql(userId, "cascade@example.com"),
        insertRefreshTokenSql(randomUUID(), userId, "cascade-refresh"),
        insertActionTokenSql(randomUUID(), userId, "email_verify", "cascade-action"),
        insertExternalLoginSql(randomUUID(), userId, "google-cascade"),
      ].join("; "),
    );
    await asSuperuser(`DELETE FROM users WHERE id = '${userId}'`);
    for (const table of ["refresh_tokens", "user_action_tokens", "user_external_logins"]) {
      expect(await asSuperuser(`SELECT count(*) FROM ${table} WHERE user_id = '${userId}'`)).toBe(
        "0",
      );
    }
  });
});
