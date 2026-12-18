import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { requireUrl } from "../retention/retention-seed.ts";

const KEY_A = "a1".repeat(32);
const KEY_B = "b2".repeat(32);
const SHORT_KEY = "c3".repeat(31);

const PERMISSION_DENIED = /permission denied/i;
const INVALID_PARAMETER = /22023|invalid_parameter_value/i;

describe("rate limits migration: rate_limit_counters and rate_limit_hit", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let appPool: PrismaClient;
  let system: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  async function hit(
    db: PrismaClient,
    keyHex: string,
    windowSeconds: number,
    limit: number,
  ): Promise<boolean> {
    const rows = await db.$queryRaw<{ allowed: boolean }[]>`
      SELECT rate_limit_hit(decode(${keyHex}, 'hex'), ${windowSeconds}::integer, ${limit}::integer)
        AS allowed`;
    return rows[0]?.allowed ?? false;
  }

  async function seedCounter(keyHex: string, windowStart: Date): Promise<void> {
    await admin.$executeRaw`
      INSERT INTO rate_limit_counters (key_hash, window_start, hits)
      VALUES (decode(${keyHex}, 'hex'), ${windowStart}, 1)`;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"));
    appPool = connect(requireUrl(urls, "s4_app"), 10);
    system = connect(requireUrl(urls, "s4_system"));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE rate_limit_counters`;
  });

  it("s4_app cannot select, insert, update or delete rate_limit_counters directly", async () => {
    await seedCounter(KEY_A, new Date());

    await expect(app.$queryRaw`SELECT * FROM rate_limit_counters`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(
      app.$executeRaw`
        INSERT INTO rate_limit_counters (key_hash, window_start, hits)
        VALUES (decode(${KEY_B}, 'hex'), now(), 1)`,
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(app.$executeRaw`UPDATE rate_limit_counters SET hits = 0`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(app.$executeRaw`DELETE FROM rate_limit_counters`).rejects.toThrow(
      PERMISSION_DENIED,
    );
  });

  it("rate_limit_hit allows up to the limit in a window and refuses after, and raises on a limit or window below 1", async () => {
    expect(await hit(app, KEY_A, 3600, 3)).toBe(true);
    expect(await hit(app, KEY_A, 3600, 3)).toBe(true);
    expect(await hit(app, KEY_A, 3600, 3)).toBe(true);
    expect(await hit(app, KEY_A, 3600, 3)).toBe(false);

    expect(await hit(app, KEY_B, 3600, 3)).toBe(true);

    const counters = await admin.$queryRaw<{ key: string; hits: number }[]>`
      SELECT encode(key_hash, 'hex') AS key, hits FROM rate_limit_counters ORDER BY key`;
    expect(counters).toEqual([
      { key: KEY_A, hits: 4 },
      { key: KEY_B, hits: 1 },
    ]);

    await expect(hit(app, KEY_A, 0, 3)).rejects.toThrow(INVALID_PARAMETER);
    await expect(hit(app, KEY_A, 3600, 0)).rejects.toThrow(INVALID_PARAMETER);
    await expect(hit(app, SHORT_KEY, 3600, 3)).rejects.toThrow(INVALID_PARAMETER);

    const publicGrants = await admin.$queryRaw<{ grantee: number }[]>`
      SELECT a.grantee::int AS grantee
      FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.proname = 'rate_limit_hit' AND a.privilege_type = 'EXECUTE' AND a.grantee = 0`;
    expect(publicGrants).toEqual([]);

    const appCanExecute = await admin.$queryRaw<{ ok: boolean }[]>`
      SELECT has_function_privilege('s4_app', 'rate_limit_hit(bytea, integer, integer)', 'EXECUTE')
        AS ok`;
    expect(appCanExecute).toEqual([{ ok: true }]);

    const definition = await admin.$queryRaw<{ definer: boolean; config: string[] | null }[]>`
      SELECT prosecdef AS definer, proconfig AS config
      FROM pg_proc WHERE proname = 'rate_limit_hit'`;
    expect(definition).toHaveLength(1);
    expect(definition[0]?.definer).toBe(true);
    expect((definition[0]?.config ?? []).some((entry) => entry.startsWith("search_path="))).toBe(
      true,
    );

    await admin.$executeRaw`TRUNCATE rate_limit_counters`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => hit(appPool, KEY_A, 3600, 5)),
    );
    expect(results.filter((allowed) => allowed)).toHaveLength(5);
  });

  it("s4_system can delete only rows whose window started more than a day ago", async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    await seedCounter(KEY_A, new Date(Date.now() - 2 * dayMs));
    await seedCounter(KEY_B, new Date());

    const deleted = await system.$executeRaw`DELETE FROM rate_limit_counters`;

    expect(deleted).toBe(1);
    const left = await admin.$queryRaw<{ key: string }[]>`
      SELECT encode(key_hash, 'hex') AS key FROM rate_limit_counters`;
    expect(left).toEqual([{ key: KEY_B }]);

    await expect(system.$queryRaw`SELECT key_hash FROM rate_limit_counters`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(system.$queryRaw`SELECT hits FROM rate_limit_counters`).rejects.toThrow(
      PERMISSION_DENIED,
    );
    await expect(
      system.$executeRaw`
        INSERT INTO rate_limit_counters (key_hash, window_start, hits)
        VALUES (decode(${KEY_A}, 'hex'), now(), 1)`,
    ).rejects.toThrow(PERMISSION_DENIED);
    await expect(system.$executeRaw`UPDATE rate_limit_counters SET hits = 9`).rejects.toThrow(
      PERMISSION_DENIED,
    );
  });
});
