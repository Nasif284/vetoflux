import { isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { FakeAccessTokens } from "../../fakes/identity/services/fake-access-tokens.ts";
import { FakeOpaqueTokenFactory } from "../../fakes/shared/services/fake-opaque-token-factory.ts";
import { FakePasswordHasher } from "../../fakes/identity/services/fake-password-hasher.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { CompleteSignUpUseCase } from "../../../src/modules/identity/application/use-cases/complete-sign-up.use-case.ts";
import type { CompleteSignUp } from "../../../src/modules/identity/application/ports/use-cases/complete-sign-up.use-case.port.ts";
import { IssueSessionUseCase } from "../../../src/modules/identity/application/use-cases/issue-session.use-case.ts";
import { StartSignUpUseCase } from "../../../src/modules/identity/application/use-cases/start-sign-up.use-case.ts";
import type { StartSignUp } from "../../../src/modules/identity/application/ports/use-cases/start-sign-up.use-case.port.ts";
import { RandomOpaqueTokenFactory } from "../../../src/shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { PrismaIdentityTransaction } from "../../../src/modules/identity/infrastructure/prisma/prisma-identity-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";

// Real time: the database sets created_at itself and its CHECKs compare it with this clock.
const NOW = new Date();
const MS_PER_MINUTE = 60_000;
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const EMAIL = "alice@example.com";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

// Hashes use fill values far from the fake token factory's (1, 2, ...), so they never collide.
function seedRequest(
  admin: PrismaClient,
  n: number,
  email: string,
  hash: Uint8Array,
  minutesAgo: number,
): Promise<number> {
  const id = `0190a1b2-0000-7000-8000-${(0x7000 + n).toString(16).padStart(12, "0")}`;
  const createdAt = new Date(NOW.getTime() - minutesAgo * MS_PER_MINUTE);
  return admin.$executeRaw`
    INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
    VALUES (${id}::uuid, ${email}::citext, ${Buffer.from(hash)},
            ${new Date(createdAt.getTime() + 30 * MS_PER_MINUTE)}::timestamptz, ${createdAt}::timestamptz)`;
}

async function count(
  admin: PrismaClient,
  what: "requests" | "users" | "used" | "outbox",
): Promise<number> {
  const queries = {
    requests: admin.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM signup_requests`,
    used: admin.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) AS "count" FROM signup_requests WHERE used_at IS NOT NULL`,
    users: admin.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM users`,
    outbox: admin.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS "count" FROM email_outbox`,
  };
  const rows = await queries[what];
  return Number(rows[0]?.count);
}

function isCode(reason: unknown, code: string): boolean {
  return isDomainError(reason) && reason.code === code;
}

describe("sign-up races with Postgres", () => {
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

  function buildStart(client: PrismaClient = app): StartSignUp {
    const ids = new SequentialIdGenerator();
    return new StartSignUpUseCase({
      transaction: new PrismaIdentityTransaction(client, {
        emailPayloadKey: PAYLOAD_KEY,
        newId: () => ids.newId(),
      }),
      tokens: new FakeOpaqueTokenFactory(),
      ids,
      clock: new FixedClock(NOW),
      settings: {
        dashboardOrigin: "https://app.vetoflux.test",
        signupCompletePath: "/signup/complete",
        loginPath: "/login",
      },
    });
  }

  function buildComplete(tokens: RandomOpaqueTokenFactory): CompleteSignUp {
    const ids = new SequentialIdGenerator();
    const clock = new FixedClock(NOW);
    return new CompleteSignUpUseCase({
      transaction: new PrismaIdentityTransaction(app, {
        emailPayloadKey: PAYLOAD_KEY,
        newId: () => ids.newId(),
      }),
      passwords: new FakePasswordHasher(),
      tokens,
      ids,
      clock,
      issueSession: new IssueSessionUseCase({
        tokens,
        accessTokens: new FakeAccessTokens({ clock, ttlSeconds: 900 }),
        ids,
        clock,
      }),
    });
  }

  it("concurrent starts for distinct emails do not starve the connection pool", async () => {
    // Two connections, five starts: a start that needs a second connection deadlocks here.
    const small = connect(requireUrl(urls, "s4_app"), 2);
    const start = buildStart(small);
    const emails = ["a1", "a2", "a3", "a4", "a5"].map((name) => `${name}@example.com`);

    const results = await Promise.allSettled(
      emails.map((email) => start.execute({ email, ip: null })),
    );

    expect(results.map((result) => result.status)).toEqual(Array(5).fill("fulfilled"));
    expect(await count(admin, "requests")).toBe(5);
  }, 10_000);

  it("two concurrent starts for an email with 2 starts in the last hour give one success and one VF_RATE_LIMITED", async () => {
    await seedRequest(admin, 1, EMAIL, new Uint8Array(32).fill(201), 30);
    await seedRequest(admin, 2, EMAIL, new Uint8Array(32).fill(202), 10);
    const start = buildStart();

    const results = await Promise.allSettled([
      start.execute({ email: EMAIL, ip: null }),
      start.execute({ email: EMAIL, ip: null }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isCode(rejected[0]?.reason, "VF_RATE_LIMITED")).toBe(true);
    expect(await count(admin, "requests")).toBe(3);
    expect(await count(admin, "outbox")).toBe(1);
  });

  it("concurrent starts that differ only in letter case count as one email", async () => {
    await seedRequest(admin, 1, EMAIL, new Uint8Array(32).fill(201), 30);
    await seedRequest(admin, 2, EMAIL, new Uint8Array(32).fill(202), 10);
    const start = buildStart();

    const results = await Promise.allSettled([
      start.execute({ email: "alice@example.com", ip: null }),
      start.execute({ email: "ALICE@Example.COM", ip: null }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((result) => result.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(isCode(rejected[0]?.reason, "VF_RATE_LIMITED")).toBe(true);
    expect(await count(admin, "requests")).toBe(3);
  });

  it("two concurrent completions of one valid link give one success and one VF_TOKEN_INVALID", async () => {
    const tokens = new RandomOpaqueTokenFactory();
    const link = tokens.create();
    await seedRequest(admin, 1, EMAIL, link.hash.toBytes(), 5);
    const complete = buildComplete(tokens);
    const input = {
      token: link.value,
      password: "correct horse battery staple",
      displayName: "Alice",
      ip: null,
      userAgent: null,
    };

    const results = await Promise.allSettled([complete.execute(input), complete.execute(input)]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isCode(rejected[0]?.reason, "VF_TOKEN_INVALID")).toBe(true);
    expect(await count(admin, "users")).toBe(1);
    expect(await count(admin, "used")).toBe(1);
  });
});
