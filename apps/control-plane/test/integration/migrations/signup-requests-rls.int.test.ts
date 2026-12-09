import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import type { TransactionClient } from "../../../src/shared/infrastructure/prisma/rls-context.ts";

const HASH_A = "a1a1a1a1";
const HASH_B = "b1b1b1b1";
const HASH_UNKNOWN = "f0f0f0f0";

const EMAIL_A = "alice@example.com";
const EMAIL_B = "bob@example.com";

const MINUTE_MS = 60 * 1000;

type Queryable = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function minutesAfter(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MINUTE_MS);
}

interface SignupRequestOptions {
  createdAt?: Date | null;
  expiresAt?: Date;
  usedAt?: Date | null;
  requestedIp?: string | null;
}

function insertSignupRequest(
  db: Queryable,
  id: string,
  email: string,
  hashHex: string,
  options: SignupRequestOptions = {},
): Promise<number> {
  const createdAt = options.createdAt ?? null;
  // Inside the 60-minute limit of ck_signup_requests__expires_at, counted from created_at.
  const expiresAt = options.expiresAt ?? minutesAfter(createdAt ?? new Date(), 30);
  const usedAt = options.usedAt ?? null;
  const requestedIp = options.requestedIp ?? null;
  return db.$executeRaw`
    INSERT INTO signup_requests (id, email, token_hash, expires_at, used_at, requested_ip, created_at)
    VALUES (${id}::uuid, ${email}::citext, decode(${hashHex}, 'hex'), ${expiresAt}::timestamptz,
            ${usedAt}::timestamptz, ${requestedIp}::inet, COALESCE(${createdAt}::timestamptz, now()))`;
}

// What s4_app may insert: created_at and used_at are not in its column grant.
function insertSignupRequestAsApp(
  db: Queryable,
  id: string,
  email: string,
  hashHex: string,
  options: { requestedIp?: string | null } = {},
): Promise<number> {
  const requestedIp = options.requestedIp ?? null;
  return db.$executeRaw`
    INSERT INTO signup_requests (id, email, token_hash, expires_at, requested_ip)
    VALUES (${id}::uuid, ${email}::citext, decode(${hashHex}, 'hex'),
            ${minutesAfter(new Date(), 30)}::timestamptz, ${requestedIp}::inet)`;
}

function insertOutbox(
  db: Queryable,
  id: string,
  toEmail: string,
  template: string,
  workspaceId: string | null = null,
): Promise<number> {
  return db.$executeRaw`
    INSERT INTO email_outbox (id, workspace_id, to_email, template, payload_enc)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${toEmail}::citext, ${template}, decode('00', 'hex'))`;
}

interface IdRow {
  id: string;
}

interface CountRow {
  n: bigint;
}

interface SmallCountRow {
  n: number;
}

interface TextRow {
  v: string | null;
}

async function onlyRow<T>(rows: Promise<T[]>): Promise<T> {
  const row = (await rows)[0];
  if (row === undefined) {
    throw new Error("expected one row");
  }
  return row;
}

/** Runs `work` in one transaction where the signup policy sees the given token hash. */
function withSignupToken<T>(
  db: PrismaClient,
  hashHex: string,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.signup_token_hash', ${hashHex}, true)`;
    return work(tx);
  });
}

function visibleSignupIds(db: Queryable): Promise<IdRow[]> {
  return db.$queryRaw<IdRow[]>`SELECT id::text AS id FROM signup_requests ORDER BY id`;
}

async function countSignupRequests(db: Queryable, email: string, since: Date): Promise<number> {
  const row = await onlyRow(
    db.$queryRaw<
      SmallCountRow[]
    >`SELECT identity_count_signup_requests(${email}::citext, ${since}::timestamptz) AS n`,
  );
  return row.n;
}

describe("signup_requests migration: row-level security, grants, count function, outbox and checks", () => {
  const { adminUrl, urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, options?: { maxConnections?: number }): PrismaClient {
    const client = createPrismaClient(url, options);
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(appUrl);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  // The admin login is a superuser, so seeding and clean-up bypass RLS.
  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE email_outbox`;
  });

  async function seedSignupRequests(): Promise<void> {
    await admin.$executeRaw`TRUNCATE signup_requests CASCADE`;
    await insertSignupRequest(admin, rowId(1), EMAIL_A, HASH_A);
    await insertSignupRequest(admin, rowId(2), EMAIL_B, HASH_B);
  }

  describe("reading and updating with the signup token hash", () => {
    beforeEach(seedSignupRequests);

    it("a fresh s4_app connection without app.signup_token_hash sees no signup requests", async () => {
      const fresh = connect(appUrl);

      const rows = await fresh.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM signup_requests`;

      expect(rows).toEqual([{ n: 0n }]);
    });

    it("a reused connection, where the setting is an empty string, sees no signup requests and does not error", async () => {
      const single = connect(appUrl, { maxConnections: 1 });
      await withSignupToken(single, HASH_A, () => Promise.resolve());

      const rows = await single.$transaction((tx) => visibleSignupIds(tx));

      expect(rows).toEqual([]);
    });

    it("an unknown token hash sees no signup requests", async () => {
      const rows = await withSignupToken(app, HASH_UNKNOWN, (tx) => visibleSignupIds(tx));

      expect(rows).toEqual([]);
    });

    it("a token hash sees only the row with that hash", async () => {
      const rows = await withSignupToken(app, HASH_A, (tx) => visibleSignupIds(tx));

      expect(rows).toEqual([{ id: rowId(1) }]);
    });

    it("the context of request A cannot update request B", async () => {
      const changed = await withSignupToken(
        app,
        HASH_A,
        (tx) =>
          tx.$executeRaw`UPDATE signup_requests SET used_at = now() WHERE email = ${EMAIL_B}::citext`,
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT used_at::text AS v FROM signup_requests WHERE id = ${rowId(2)}::uuid`,
      );
      expect(changed).toBe(0);
      expect(row.v).toBeNull();
    });

    it("s4_app can set used_at on its own request", async () => {
      const changed = await withSignupToken(
        app,
        HASH_A,
        (tx) => tx.$executeRaw`UPDATE signup_requests SET used_at = now()`,
      );

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT used_at::text AS v FROM signup_requests WHERE id = ${rowId(1)}::uuid`,
      );
      expect(changed).toBe(1);
      expect(row.v).not.toBeNull();
    });

    it("s4_app cannot update the email of its own request", async () => {
      await expect(
        withSignupToken(
          app,
          HASH_A,
          (tx) => tx.$executeRaw`UPDATE signup_requests SET email = 'other@example.com'::citext`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot update the token_hash of its own request", async () => {
      await expect(
        withSignupToken(
          app,
          HASH_A,
          (tx) => tx.$executeRaw`UPDATE signup_requests SET token_hash = decode('c1c1', 'hex')`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot update the expires_at of its own request", async () => {
      await expect(
        withSignupToken(
          app,
          HASH_A,
          (tx) =>
            tx.$executeRaw`UPDATE signup_requests SET expires_at = now() + interval '10 years'`,
        ),
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot delete signup requests, not even its own", async () => {
      await expect(
        withSignupToken(app, HASH_A, (tx) => tx.$executeRaw`DELETE FROM signup_requests`),
      ).rejects.toThrow(/permission denied/i);
    });
  });


  describe("a used request cannot be changed back or used again", () => {
    const createdAt = new Date("2026-01-10T10:00:00.000Z");
    const usedAt = new Date("2026-01-10T10:10:00.000Z");

    beforeEach(async () => {
      await admin.$executeRaw`TRUNCATE signup_requests CASCADE`;
      await insertSignupRequest(admin, rowId(1), EMAIL_A, HASH_A, { createdAt, usedAt });
    });

    async function storedUsedAt(): Promise<string | null> {
      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT used_at::text AS v FROM signup_requests WHERE id = ${rowId(1)}::uuid`,
      );
      return row.v;
    }

    it("s4_app with the hash cannot set used_at back to NULL on a used row", async () => {
      const before = await storedUsedAt();

      // Either no row matches the policy or the update is refused; the row must stay as it is.
      const outcome = await withSignupToken(
        app,
        HASH_A,
        (tx) => tx.$executeRaw`UPDATE signup_requests SET used_at = NULL`,
      ).catch((error: unknown) => error);

      expect(outcome === 0 || outcome instanceof Error).toBe(true);
      expect(await storedUsedAt()).toBe(before);
      expect(before).not.toBeNull();
    });

    it("s4_app with the hash cannot set used_at again on an already used row", async () => {
      const before = await storedUsedAt();

      const outcome = await withSignupToken(
        app,
        HASH_A,
        (tx) => tx.$executeRaw`UPDATE signup_requests SET used_at = now()`,
      ).catch((error: unknown) => error);

      expect(outcome === 0 || outcome instanceof Error).toBe(true);
      expect(await storedUsedAt()).toBe(before);
    });

    it("s4_app with the hash can still read the used row", async () => {
      const rows = await withSignupToken(app, HASH_A, (tx) => visibleSignupIds(tx));

      expect(rows).toEqual([{ id: rowId(1) }]);
    });
  });

  describe("inserting", () => {
    beforeEach(seedSignupRequests);

    it("s4_app cannot insert a row that sets created_at", async () => {
      await expect(
        app.$executeRaw`
          INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
          VALUES (${rowId(40)}::uuid, 'x@example.com'::citext, decode('aa01', 'hex'),
                  now() + interval '30 minutes', now())`,
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app cannot insert a row that sets used_at", async () => {
      await expect(
        app.$executeRaw`
          INSERT INTO signup_requests (id, email, token_hash, expires_at, used_at)
          VALUES (${rowId(41)}::uuid, 'x@example.com'::citext, decode('aa02', 'hex'),
                  now() + interval '30 minutes', now())`,
      ).rejects.toThrow(/permission denied/i);
    });

    it("s4_app can insert a signup request without any setting", async () => {
      await insertSignupRequestAsApp(app, rowId(3), "carol@example.com", "c3c3c3c3", {
        requestedIp: "203.0.113.5",
      });

      const row = await onlyRow(
        admin.$queryRaw<
          TextRow[]
        >`SELECT host(requested_ip) AS v FROM signup_requests WHERE id = ${rowId(3)}::uuid`,
      );
      expect(row.v).toBe("203.0.113.5");
    });
  });

  describe("identity_count_signup_requests", () => {
    const since = new Date("2026-01-10T12:00:00.000Z");

    it("counts only that email, ignores letter case, and counts only rows created at or after p_since", async () => {
      await admin.$executeRaw`TRUNCATE signup_requests`;
      const before = new Date("2026-01-10T11:59:59.000Z");
      const atSince = since;
      const later = new Date("2026-01-10T12:30:00.000Z");
      await insertSignupRequest(admin, rowId(10), "carol@x.com", "d1d1d1d1", { createdAt: before });
      await insertSignupRequest(admin, rowId(11), "carol@x.com", "d2d2d2d2", {
        createdAt: atSince,
      });
      await insertSignupRequest(admin, rowId(12), "CAROL@X.com", "d3d3d3d3", { createdAt: later });
      await insertSignupRequest(admin, rowId(13), "dave@x.com", "d4d4d4d4", { createdAt: later });

      expect(await countSignupRequests(app, "carol@x.com", since)).toBe(2);
      expect(await countSignupRequests(app, "Carol@X.COM", since)).toBe(2);
      expect(await countSignupRequests(app, "dave@x.com", since)).toBe(1);
      expect(await countSignupRequests(app, "nobody@x.com", since)).toBe(0);
    });

    it("exists, and PUBLIC cannot execute it", async () => {
      const row = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n
          FROM pg_proc p
          WHERE p.proname = 'identity_count_signup_requests' AND p.proacl IS NOT NULL`,
      );
      const publicGrants = await onlyRow(
        admin.$queryRaw<CountRow[]>`
          SELECT count(*) AS n
          FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) AS acl
          WHERE p.proname = 'identity_count_signup_requests'
            AND acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'`,
      );

      expect(row.n).toBe(1n);
      expect(publicGrants.n).toBe(0n);
    });

    it("s4_app can execute it", async () => {
      const row = await onlyRow(
        admin.$queryRaw<TextRow[]>`
          SELECT has_function_privilege('s4_app', p.oid, 'EXECUTE')::text AS v
          FROM pg_proc p
          WHERE p.proname = 'identity_count_signup_requests'`,
      );

      expect(row.v).toBe("true");
    });

    it("is SECURITY DEFINER, owned by s4_migrator, with a pinned search_path, and returns one integer", async () => {
      const row = await onlyRow(
        admin.$queryRaw<
          {
            definer: boolean;
            owner: string;
            config: string | null;
            returnsSet: boolean;
            returnType: string;
          }[]
        >`
          SELECT p.prosecdef AS definer,
                 r.rolname::text AS owner,
                 array_to_string(p.proconfig, ',') AS config,
                 p.proretset AS "returnsSet",
                 p.prorettype::regtype::text AS "returnType"
          FROM pg_proc p
          JOIN pg_roles r ON r.oid = p.proowner
          WHERE p.proname = 'identity_count_signup_requests'`,
      );

      expect(row).toEqual({
        definer: true,
        owner: "s4_migrator",
        config: "search_path=pg_catalog, public, pg_temp",
        returnsSet: false,
        returnType: "integer",
      });
    });

    it("a second transaction for the same email, in any letter case, waits for the first to finish", async () => {
      await admin.$executeRaw`TRUNCATE signup_requests`;
      const other = connect(appUrl);
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let signalLocked: () => void = () => undefined;
      const locked = new Promise<void>((resolve) => {
        signalLocked = resolve;
      });

      const first = app.$transaction(
        async (tx) => {
          await countSignupRequests(tx, "Carol@x.com", since);
          signalLocked();
          await released;
        },
        { timeout: 30_000 },
      );

      try {
        await Promise.race([locked, first]);

        await expect(
          other.$transaction(async (tx) => {
            await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
            return countSignupRequests(tx, "carol@X.com", since);
          }),
        ).rejects.toThrow(/lock timeout/i);
      } finally {
        release();
        await first;
      }

      const after = await other.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
        return countSignupRequests(tx, "carol@X.com", since);
      });
      expect(after).toBe(0);
    });
  });

  describe("email_outbox for sign-up emails", () => {
    for (const template of ["signup_continue", "signup_existing_account"]) {
      it(`s4_app without app.user_id can queue '${template}' to any address`, async () => {
        await insertOutbox(app, rowId(20), "stranger@example.com", template);

        const row = await onlyRow(
          admin.$queryRaw<
            TextRow[]
          >`SELECT template AS v FROM email_outbox WHERE id = ${rowId(20)}::uuid`,
        );
        expect(row.v).toBe(template);
      });
    }

    for (const template of ["invite", "password_reset", "email_verify"]) {
      it(`refuses '${template}' without app.user_id`, async () => {
        await expect(
          insertOutbox(app, rowId(21), "stranger@example.com", template),
        ).rejects.toThrow(/row-level security/i);
      });
    }

    for (const template of ["signup_continue", "signup_existing_account"]) {
      it(`refuses '${template}' that carries a workspace_id`, async () => {
        await expect(
          insertOutbox(
            app,
            rowId(22),
            "stranger@example.com",
            template,
            "0190a1b2-0000-7000-8000-0000000000aa",
          ),
        ).rejects.toThrow(/row-level security/i);
      });
    }

    it("s4_app still cannot read the outbox", async () => {
      await expect(
        app.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM email_outbox`,
      ).rejects.toThrow(/permission denied/i);
    });
  });

  describe("constraints", () => {
    beforeEach(seedSignupRequests);

    const createdAt = new Date("2026-01-10T10:00:00.000Z");

    it("expires_at more than 60 minutes after created_at violates ck_signup_requests__expires_at", async () => {
      await expect(
        insertSignupRequest(admin, rowId(33), "carol@example.com", "e3e3", {
          createdAt,
          expiresAt: minutesAfter(createdAt, 61),
        }),
      ).rejects.toThrow(/ck_signup_requests__expires_at/);
    });

    it("expires_at before created_at violates ck_signup_requests__expires_at", async () => {
      await expect(
        insertSignupRequest(admin, rowId(34), "carol@example.com", "e4e4", {
          createdAt,
          expiresAt: minutesAfter(createdAt, -1),
        }),
      ).rejects.toThrow(/ck_signup_requests__expires_at/);
    });

    it("expires_at equal to created_at violates ck_signup_requests__expires_at", async () => {
      await expect(
        insertSignupRequest(admin, rowId(35), "carol@example.com", "e5e5", {
          createdAt,
          expiresAt: createdAt,
        }),
      ).rejects.toThrow(/ck_signup_requests__expires_at/);
    });

    it("used_at before created_at violates ck_signup_requests__used_at", async () => {
      await expect(
        insertSignupRequest(admin, rowId(36), "carol@example.com", "e6e6", {
          createdAt,
          usedAt: minutesAfter(createdAt, -1),
        }),
      ).rejects.toThrow(/ck_signup_requests__used_at/);
    });

    it("expires_at exactly 60 minutes after created_at is accepted", async () => {
      await expect(
        insertSignupRequest(admin, rowId(37), "carol@example.com", "e7e7", {
          createdAt,
          expiresAt: minutesAfter(createdAt, 60),
        }),
      ).resolves.toBe(1);
    });

    it("token_hash is unique", async () => {
      await expect(
        insertSignupRequest(admin, rowId(30), "carol@example.com", HASH_A),
      ).rejects.toThrow(/unique|duplicate/i);
    });

    it("email is required", async () => {
      await expect(
        admin.$executeRaw`
          INSERT INTO signup_requests (id, email, token_hash, expires_at)
          VALUES (${rowId(31)}::uuid, ${null}::citext, decode('e1e1', 'hex'), now())`,
      ).rejects.toThrow(/not-null|null value/i);
    });

    it("expires_at is required", async () => {
      await expect(
        admin.$executeRaw`
          INSERT INTO signup_requests (id, email, token_hash, expires_at)
          VALUES (${rowId(32)}::uuid, 'carol@example.com'::citext, decode('e2e2', 'hex'), ${null}::timestamptz)`,
      ).rejects.toThrow(/not-null|null value/i);
    });
  });
});
