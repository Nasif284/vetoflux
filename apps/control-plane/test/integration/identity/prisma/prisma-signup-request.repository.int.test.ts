import { isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { SignupRequest } from "../../../../src/modules/identity/domain/entities/signup-request.entity.ts";
import { EmailAddress } from "../../../../src/modules/identity/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../src/modules/identity/domain/value-objects/token-hash.value-object.ts";
import { PrismaSignupRequestRepository } from "../../../../src/modules/identity/infrastructure/prisma/repositories/prisma-signup-request.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  setSignupTokenHash,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const NOW = new Date("2026-12-08T10:00:00.000Z");
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function requestId(n: number): string {
  return `0190a1b2-0000-7000-8000-${(0x3000 + n).toString(16).padStart(12, "0")}`;
}

function hashOf(n: number): TokenHash {
  return TokenHash.create(new Uint8Array(32).fill(n));
}

interface RequestOverrides {
  email?: string;
  expiresAt?: Date;
  usedAt?: Date | null;
  requestedIp?: string | null;
  createdAt?: Date;
}

// Request number `n` gets its own id and hash, so tests only say what differs.
function buildRequest(n: number, overrides: RequestOverrides = {}): SignupRequest {
  const createdAt = overrides.createdAt ?? new Date("2026-12-08T08:09:10.789Z");
  return SignupRequest.restore({
    id: requestId(n),
    email: EmailAddress.create(overrides.email ?? "Alice@Example.com"),
    tokenHash: hashOf(n),
    // Inside the database limit: after created_at and at most 60 minutes later.
    expiresAt: overrides.expiresAt ?? new Date(createdAt.getTime() + 30 * MINUTE_MS),
    usedAt: overrides.usedAt === undefined ? null : overrides.usedAt,
    requestedIp: overrides.requestedIp === undefined ? "203.0.113.7" : overrides.requestedIp,
    createdAt,
  });
}

// A request created now, for `add`: the database sets created_at itself.
function buildFreshRequest(n: number, overrides: RequestOverrides = {}): SignupRequest {
  return buildRequest(n, { createdAt: new Date(), ...overrides });
}

// Inserts the row as the superuser, so these tests do not depend on `add`.
function seedRequest(admin: PrismaClient, request: SignupRequest): Promise<number> {
  return seedRawRequest(admin, request.id, request.email.value, request.tokenHash.toBytes(), {
    expiresAt: request.expiresAt,
    usedAt: request.usedAt,
    requestedIp: request.requestedIp,
    createdAt: request.createdAt,
  });
}

interface RawOptions {
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

function seedRawRequest(
  admin: PrismaClient,
  id: string,
  email: string,
  hash: Uint8Array,
  options: RawOptions,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO signup_requests (id, email, token_hash, expires_at, used_at, requested_ip, created_at)
    VALUES (${id}::uuid, ${email}::citext, ${Buffer.from(hash)},
            ${options.expiresAt}::timestamptz, ${options.usedAt}::timestamptz,
            ${options.requestedIp}::inet, ${options.createdAt}::timestamptz)`;
}

interface StoredRequest {
  id: string;
  email: string;
  tokenHashHex: string;
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

function readStored(admin: PrismaClient): Promise<StoredRequest[]> {
  return admin.$queryRaw<StoredRequest[]>`
    SELECT id::text AS "id", email::text AS "email", encode(token_hash, 'hex') AS "tokenHashHex",
           expires_at AS "expiresAt", used_at AS "usedAt", host(requested_ip) AS "requestedIp",
           created_at AS "createdAt"
    FROM signup_requests ORDER BY id`;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function requireRequest(request: SignupRequest | null): SignupRequest {
  if (request === null) {
    throw new Error("expected the request to exist");
  }
  return request;
}

// With `createdAtFromDatabase`, created_at is set by the database (s4_app cannot send it), so it
// is only checked to be recent.
function expectSameRequest(
  actual: SignupRequest,
  expected: SignupRequest,
  options: { createdAtFromDatabase?: boolean } = {},
): void {
  expect(actual.id).toBe(expected.id);
  expect(actual.email.value).toBe(expected.email.value);
  expect(Array.from(actual.tokenHash.toBytes())).toEqual(Array.from(expected.tokenHash.toBytes()));
  expect(actual.expiresAt.getTime()).toBe(expected.expiresAt.getTime());
  expect(actual.usedAt?.getTime() ?? null).toBe(expected.usedAt?.getTime() ?? null);
  expect(actual.requestedIp).toBe(expected.requestedIp);
  if (options.createdAtFromDatabase === true) {
    expect(Math.abs(actual.createdAt.getTime() - Date.now())).toBeLessThan(MINUTE_MS);
  } else {
    expect(actual.createdAt.getTime()).toBe(expected.createdAt.getTime());
  }
}

describe("PrismaSignupRequestRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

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
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
  });

  // A transaction that can see only the request with `visibleHash`, like `asSignupToken`.
  function withToken<T>(
    visibleHash: TokenHash,
    work: (repository: PrismaSignupRequestRepository, tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return app.$transaction(async (tx) => {
      await setSignupTokenHash(tx, visibleHash.toBytes());
      return work(new PrismaSignupRequestRepository(tx), tx);
    });
  }

  it("add then findByHash returns the same request, with the email as typed", async () => {
    const request = buildFreshRequest(1, { email: "Alice@Example.com" });

    await app.$transaction((tx) => new PrismaSignupRequestRepository(tx).add(request));
    const found = requireRequest(await withToken(hashOf(1), (repo) => repo.findByHash(hashOf(1))));

    expectSameRequest(found, request, { createdAtFromDatabase: true });
    expect(found.email.value).toBe("Alice@Example.com");
  });

  it("add works without any setting and stores every field", async () => {
    const request = buildFreshRequest(1, { requestedIp: null });

    await app.$transaction((tx) => new PrismaSignupRequestRepository(tx).add(request));

    const stored = await readStored(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(request.id);
    expect(stored[0]?.email).toBe("Alice@Example.com");
    expect(stored[0]?.tokenHashHex).toBe("01".repeat(32));
    expect(stored[0]?.requestedIp).toBeNull();
    expect(stored[0]?.usedAt).toBeNull();
    expect(Math.abs((stored[0]?.createdAt.getTime() ?? 0) - Date.now())).toBeLessThan(MINUTE_MS);
  });

  it("add refuses a duplicate token hash", async () => {
    await seedRequest(admin, buildRequest(1));
    const duplicate = SignupRequest.restore({
      id: requestId(2),
      email: EmailAddress.create("bob@example.com"),
      tokenHash: hashOf(1),
      expiresAt: new Date(Date.now() + 30 * MINUTE_MS),
      usedAt: null,
      requestedIp: null,
      createdAt: new Date(),
    });

    await rejectionOf(
      app.$transaction((tx) => new PrismaSignupRequestRepository(tx).add(duplicate)),
    );

    expect(await readStored(admin)).toHaveLength(1);
  });

  it("findByHash returns null for another hash even though the row exists (RLS)", async () => {
    await seedRequest(admin, buildRequest(1));

    const other = await withToken(hashOf(2), (repo) => repo.findByHash(hashOf(1)));

    expect(other).toBeNull();
  });

  it("findByHash returns null when no setting is made (RLS)", async () => {
    await seedRequest(admin, buildRequest(1));

    const found = await app.$transaction((tx) =>
      new PrismaSignupRequestRepository(tx).findByHash(hashOf(1)),
    );

    expect(found).toBeNull();
  });

  it("findByHash finds a used or expired request", async () => {
    const used = buildRequest(1, { usedAt: new Date("2026-12-08T09:00:00.000Z") });
    const expired = buildRequest(2, {
      createdAt: new Date("2026-12-07T08:00:00.000Z"),
      expiresAt: new Date("2026-12-07T09:00:00.000Z"),
    });
    await seedRequest(admin, used);
    await seedRequest(admin, expired);

    expectSameRequest(
      requireRequest(await withToken(hashOf(1), (repo) => repo.findByHash(hashOf(1)))),
      used,
    );
    expectSameRequest(
      requireRequest(await withToken(hashOf(2), (repo) => repo.findByHash(hashOf(2)))),
      expired,
    );
  });

  it("findByHashForUpdate returns null for another hash or an unknown one", async () => {
    await seedRequest(admin, buildRequest(1));

    expect(await withToken(hashOf(2), (repo) => repo.findByHashForUpdate(hashOf(1)))).toBeNull();
    expect(await withToken(hashOf(99), (repo) => repo.findByHashForUpdate(hashOf(99)))).toBeNull();
  });

  it("findByHashForUpdate returns null for a used request, while findByHash still finds it", async () => {
    await seedRequest(admin, buildRequest(1, { usedAt: new Date("2026-12-08T09:00:00.000Z") }));

    expect(await withToken(hashOf(1), (repo) => repo.findByHashForUpdate(hashOf(1)))).toBeNull();
    expect(await withToken(hashOf(1), (repo) => repo.findByHash(hashOf(1)))).not.toBeNull();
  });

  it("findByHashForUpdate locks the row until the transaction ends", async () => {
    await seedRequest(admin, buildRequest(1));
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });

    const first = withToken(hashOf(1), async (repo) => {
      await repo.findByHashForUpdate(hashOf(1));
      markLocked();
      await released;
    });

    try {
      await Promise.race([locked, first]);

      // While the first transaction holds the lock, the second must wait: with a short
      // lock_timeout it fails instead of returning.
      const waiting = withToken(hashOf(1), async (repo, tx) => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
        return repo.findByHashForUpdate(hashOf(1));
      });
      await expect(waiting).rejects.toThrow(/lock timeout/i);
    } finally {
      release();
      await first;
    }

    const after = await withToken(hashOf(1), async (repo, tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
      return repo.findByHashForUpdate(hashOf(1));
    });
    expect(after?.id).toBe(requestId(1));
  });

  it("save writes used_at and nothing else", async () => {
    const request = buildRequest(1, { createdAt: new Date(NOW.getTime() - 5 * MINUTE_MS) });
    await seedRequest(admin, request);
    const before = await readStored(admin);

    const loaded = requireRequest(await withToken(hashOf(1), (repo) => repo.findByHash(hashOf(1))));
    loaded.consume(NOW);
    await withToken(hashOf(1), (repo) => repo.save(loaded));

    const after = await readStored(admin);
    expect(after).toHaveLength(1);
    expect(after[0]?.usedAt?.getTime()).toBe(NOW.getTime());
    expect({ ...after[0], usedAt: null }).toEqual({ ...before[0], usedAt: null });
  });

  it("save of a request that is not stored or not visible throws and changes nothing", async () => {
    const recent = { createdAt: new Date(NOW.getTime() - 5 * MINUTE_MS) };
    const hidden = buildRequest(1, recent);
    await seedRequest(admin, hidden);
    const neverAdded = buildRequest(2, recent);
    hidden.consume(NOW);
    neverAdded.consume(NOW);

    await rejectionOf(withToken(hashOf(2), (repo) => repo.save(neverAdded)));
    // Row 1 exists but this transaction can only see hash 2.
    await rejectionOf(withToken(hashOf(2), (repo) => repo.save(hidden)));

    const stored = await readStored(admin);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.usedAt).toBeNull();
  });

  it("countCreatedSince counts only that email, ignores letter case, and only since `since`", async () => {
    const since = new Date(NOW.getTime() - HOUR_MS);
    await seedRequest(admin, buildRequest(1, { email: "alice@example.com", createdAt: NOW }));
    await seedRequest(admin, buildRequest(2, { email: "ALICE@example.com", createdAt: since }));
    await seedRequest(
      admin,
      buildRequest(3, { email: "alice@example.com", createdAt: new Date(since.getTime() - 1) }),
    );
    await seedRequest(
      admin,
      buildRequest(4, { email: "alice@example.com", createdAt: NOW, usedAt: NOW }),
    );
    await seedRequest(admin, buildRequest(5, { email: "bob@example.com", createdAt: NOW }));

    const count = await app.$transaction((tx) =>
      new PrismaSignupRequestRepository(tx).countCreatedSince(
        EmailAddress.create("Alice@Example.com"),
        since,
      ),
    );

    expect(count).toBe(3);
  });

  it("a stored row that breaks a domain rule throws a plain Error, not a DomainError", async () => {
    // The hash is valid, so the row is found; the email is not an address, so mapping fails.
    await seedRawRequest(admin, requestId(1), "not an email", hashOf(5).toBytes(), {
      expiresAt: new Date(NOW.getTime() + 30 * MINUTE_MS),
      usedAt: null,
      requestedIp: null,
      createdAt: NOW,
    });

    const error = await rejectionOf(withToken(hashOf(5), (repo) => repo.findByHash(hashOf(5))));
    const lockedError = await rejectionOf(
      withToken(hashOf(5), (repo) => repo.findByHashForUpdate(hashOf(5))),
    );

    for (const failure of [error, lockedError]) {
      expect(failure).toBeInstanceOf(Error);
      expect(isDomainError(failure)).toBe(false);
    }
  });
});
