import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { IdempotencyKeyClaim } from "../../../../src/modules/workspaces/application/ports/repositories/idempotency-key.repository.port.ts";
import { PrismaIdempotencyKeyRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-idempotency-key.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withUser,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const SCOPE = "POST /workspaces";
const KEY = "request-key-1234";
const HOUR_MS = 60 * 60 * 1000;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function idOf(n: number): string {
  return `0190a1b2-0000-7000-8000-${(0x2000 + n).toString(16).padStart(12, "0")}`;
}

function hashOf(n: number): Uint8Array {
  return new Uint8Array(32).fill(n);
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
}

interface StoredKey {
  id: string;
  userId: string;
  result: string | null;
  expiresAt: Date;
}

function readAllStored(admin: PrismaClient): Promise<StoredKey[]> {
  return admin.$queryRaw<StoredKey[]>`
    SELECT id::text AS "id", user_id::text AS "userId", result::text AS "result",
           expires_at AS "expiresAt"
    FROM idempotency_keys ORDER BY id`;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function requireNew(claim: IdempotencyKeyClaim): string {
  if (claim.status !== "new") {
    throw new Error("expected a new claim");
  }
  return claim.id;
}

describe("PrismaIdempotencyKeyRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let nextId: number;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    nextId = 1;
    await admin.$executeRaw`TRUNCATE users CASCADE`;
    await seedUser(admin, USER_A, "alice@example.com");
    await seedUser(admin, USER_B, "bob@example.com");
  });

  interface ClaimOptions {
    userId?: string;
    scope?: string;
    key?: string;
    hash?: Uint8Array;
    now?: Date;
  }

  function repositoryOn(tx: TransactionClient): PrismaIdempotencyKeyRepository {
    return new PrismaIdempotencyKeyRepository(tx, { newId: () => idOf(nextId++) });
  }

  function claimIn(
    tx: TransactionClient,
    options: ClaimOptions = {},
  ): Promise<IdempotencyKeyClaim> {
    return repositoryOn(tx).claim({
      userId: UserId.create(options.userId ?? USER_A),
      scope: options.scope ?? SCOPE,
      key: options.key ?? KEY,
      requestHash: options.hash ?? hashOf(1),
      now: options.now ?? new Date(),
    });
  }

  function claim(options: ClaimOptions = {}): Promise<IdempotencyKeyClaim> {
    return withUser(app, options.userId ?? USER_A, (tx) => claimIn(tx, options));
  }

  function complete(userId: string, id: string, result: object): Promise<void> {
    return withUser(app, userId, (tx) => repositoryOn(tx).complete(id, result));
  }

  it("the first claim is new, with an id from newId, and stores an open row expiring in 24 hours", async () => {
    const now = new Date();

    const claimed = await claim({ now });

    expect(claimed).toEqual({ status: "new", id: idOf(1) });
    const stored = await readAllStored(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(idOf(1));
    expect(stored[0]?.userId).toBe(USER_A);
    expect(stored[0]?.result).toBeNull();
    expect(stored[0]?.expiresAt.getTime()).toBe(now.getTime() + 24 * HOUR_MS);
  });

  it("a completed key replays the stored result for the same user, scope, key and hash", async () => {
    const result = {
      id: "ws_1",
      name: "Acme",
      nested: { list: [1, 2, 3], flag: true, none: null },
    };
    await complete(USER_A, requireNew(await claim()), result);

    const second = await claim();

    expect(second).toEqual({ status: "replay", result });
  });

  it("the same key with a different request hash is a mismatch", async () => {
    await complete(USER_A, requireNew(await claim()), { ok: true });

    const second = await claim({ hash: hashOf(2) });

    expect(second).toEqual({ status: "mismatch" });
  });

  it("the same key from another user is a separate, new key", async () => {
    await complete(USER_A, requireNew(await claim()), { owner: "alice" });

    const other = await claim({ userId: USER_B });

    expect(other.status).toBe("new");
    const stored = await readAllStored(admin);
    expect(stored.map((row) => row.userId).sort()).toEqual([USER_A, USER_B]);
  });

  it("the same key in another scope is a separate, new key", async () => {
    await claim();

    const other = await claim({ scope: "POST /workspaces/ws_1/invites" });

    expect(other.status).toBe("new");
    expect(await readAllStored(admin)).toHaveLength(2);
  });

  it("a second request with the same key waits for the first, then replays its result once", async () => {
    let bodyRuns = 0;
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markClaimed: () => void = () => undefined;
    const claimed = new Promise<void>((resolve) => {
      markClaimed = resolve;
    });
    const events: string[] = [];

    const first = withUser(app, USER_A, async (tx) => {
      const id = requireNew(await claimIn(tx));
      bodyRuns += 1;
      markClaimed();
      await released;
      await repositoryOn(tx).complete(id, { created: "ws_first" });
      events.push("first-transaction-ends");
    });

    try {
      await claimed;
      const second = withUser(app, USER_A, async (tx) => {
        const outcome = await claimIn(tx);
        events.push("second-claim-returns");
        if (outcome.status === "new") {
          bodyRuns += 1;
        }
        return outcome;
      });

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(events).toEqual([]);

      release();
      const secondOutcome = await second;
      await first;

      expect(events).toEqual(["first-transaction-ends", "second-claim-returns"]);
      expect(secondOutcome).toEqual({ status: "replay", result: { created: "ws_first" } });
      expect(bodyRuns).toBe(1);
      expect(await readAllStored(admin)).toHaveLength(1);
    } finally {
      release();
      await first;
    }
  });

  it("when the first request rolls back, a waiting request gets a new claim", async () => {
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markClaimed: () => void = () => undefined;
    const claimed = new Promise<void>((resolve) => {
      markClaimed = resolve;
    });
    const failure = new Error("use case failed");

    const first = rejectionOf(
      withUser(app, USER_A, async (tx) => {
        await claimIn(tx);
        markClaimed();
        await released;
        throw failure;
      }),
    );

    try {
      await claimed;
      const second = claim();
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();

      expect(await first).toBe(failure);
      expect((await second).status).toBe("new");
      const stored = await readAllStored(admin);
      expect(stored).toHaveLength(1);
      expect(stored[0]?.result).toBeNull();
    } finally {
      release();
      await first;
    }
  });

  it("complete rejects for an unknown id", async () => {
    await rejectionOf(complete(USER_A, idOf(999), { ok: true }));
  });

  it("complete rejects for another user's key and leaves its result unchanged", async () => {
    const id = requireNew(await claim({ userId: USER_B }));

    await rejectionOf(complete(USER_A, id, { changed: true }));

    const stored = await readAllStored(admin);
    expect(stored[0]?.result).toBeNull();
  });
});
