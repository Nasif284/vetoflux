import { isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { FakeAccessTokens } from "../../fakes/identity/services/fake-access-tokens.ts";
import { FakeDelay } from "../../fakes/identity/services/fake-delay.ts";
import { FakePasswordHasher } from "../../fakes/identity/services/fake-password-hasher.ts";
import { FakeRateLimiter } from "../../fakes/identity/services/fake-rate-limiter.ts";
import { IssueSessionUseCase } from "../../../src/modules/identity/application/use-cases/issue-session.use-case.ts";
import { RefreshSessionUseCase } from "../../../src/modules/identity/application/use-cases/refresh-session.use-case.ts";
import { RequestPasswordResetUseCase } from "../../../src/modules/identity/application/use-cases/request-password-reset.use-case.ts";
import { ResetPasswordUseCase } from "../../../src/modules/identity/application/use-cases/reset-password.use-case.ts";
import { PrismaIdentityLookupRepository } from "../../../src/modules/identity/infrastructure/repositories/prisma-identity-lookup.repository.ts";
import { PrismaIdentityTransaction } from "../../../src/modules/identity/infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import type { TokenHash } from "../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import { RandomOpaqueTokenFactory } from "../../../src/shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaTransactionScope } from "../../../src/shared/infrastructure/prisma/transaction-scope.ts";
import { SystemClock } from "../../../src/shared/infrastructure/system/system-clock.ts";
import { UuidV7IdGenerator } from "../../../src/shared/infrastructure/system/uuidv7-id-generator.ts";

const USER_ID = "0190a1b2-0000-7000-8000-00000000000a";
const EMAIL = "alice@example.com";
const OLD_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g";
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const IP = "203.0.113.7";
const NEW_PASSWORD = "correct horse battery staple";
const REFRESH_RACE_REPETITIONS = 50;
const GENEROUS_LIMIT = { limit: 100_000, windowSeconds: 3600 };

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

class RecordingTokens extends RandomOpaqueTokenFactory {
  readonly issued: string[] = [];

  override create(): { value: string; hash: TokenHash } {
    const token = super.create();
    this.issued.push(token.value);
    return token;
  }
}

async function countOf(
  admin: PrismaClient,
  query: "openResetTokens" | "liveSessions",
): Promise<number> {
  const rows =
    query === "openResetTokens"
      ? await admin.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM user_action_tokens
          WHERE user_id = ${USER_ID}::uuid AND used_at IS NULL`
      : await admin.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM refresh_tokens
          WHERE user_id = ${USER_ID}::uuid AND revoked_at IS NULL`;
  return Number(rows[0]?.n);
}

function codeOf(result: PromiseSettledResult<unknown>): string {
  if (result.status === "fulfilled") {
    return "ok";
  }
  const reason: unknown = result.reason;
  return isDomainError(reason) ? reason.code : `unexpected: ${String(reason)}`;
}

describe("password reset races with Postgres", () => {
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
    app = connect(requireUrl(urls, "s4_app"), 8);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, refresh_tokens, user_action_tokens, user_external_logins, users CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, password_hash, security_stamp, email_verified_at, updated_at)
      VALUES (${USER_ID}::uuid, ${EMAIL}::citext, 'Alice', ${OLD_HASH}, 'stamp', now(), now())`;
  });

  function world() {
    const ids = new UuidV7IdGenerator();
    const clock = new SystemClock();
    const tokens = new RecordingTokens();
    const transaction = new PrismaIdentityTransaction(
      app,
      { emailPayloadKey: PAYLOAD_KEY, newId: () => ids.newId() },
      new PrismaTransactionScope(app),
    );
    const lookup = new PrismaIdentityLookupRepository(app);
    const accessTokens = new FakeAccessTokens({ clock, ttlSeconds: 900 });
    const issueSession = new IssueSessionUseCase({ tokens, accessTokens, ids, clock });

    const forgot = new RequestPasswordResetUseCase({
      lookup,
      transaction,
      tokens,
      rateLimiter: new FakeRateLimiter(),
      delay: new FakeDelay(),
      ids,
      clock,
      settings: {
        dashboardOrigin: "https://app.vetoflux.test",
        resetPasswordPath: "/reset-password",
        perEmail: GENEROUS_LIMIT,
        perIp: GENEROUS_LIMIT,
        minResponseMs: 0,
      },
    });
    const reset = new ResetPasswordUseCase({
      lookup,
      transaction,
      tokens,
      passwords: new FakePasswordHasher(),
      rateLimiter: new FakeRateLimiter(),
      ids,
      clock,
      settings: { perIp: GENEROUS_LIMIT },
    });
    const refresh = new RefreshSessionUseCase({
      lookup,
      transaction,
      tokens,
      accessTokens,
      ids,
      clock,
    });

    async function newLink(): Promise<string> {
      const before = tokens.issued.length;
      await forgot.execute({ email: EMAIL, ip: IP });
      const link = tokens.issued[before];
      if (link === undefined) {
        throw new Error("test setup: forgot issued no token");
      }
      return link;
    }

    async function newSession(): Promise<string> {
      const session = await transaction.asUser(UserId.create(USER_ID), (repositories) =>
        issueSession.execute({
          userId: UserId.create(USER_ID),
          ip: IP,
          userAgent: "Firefox/130",
          repositories,
        }),
      );
      return session.refreshToken.value;
    }

    return {
      forgot: () => forgot.execute({ email: EMAIL, ip: IP }),
      reset: (token: string) => reset.execute({ token, password: NEW_PASSWORD, ip: IP }),
      refresh: (refreshToken: string) =>
        refresh.execute({ refreshToken, ip: IP, userAgent: "Firefox/130" }),
      newLink,
      newSession,
    };
  }

  it("two concurrent resets with one token: one succeeds, one VF_TOKEN_INVALID", async () => {
    const { newLink, reset } = world();
    const link = await newLink();

    const results = await Promise.allSettled([reset(link), reset(link)]);

    expect(results.map(codeOf).sort()).toEqual(["VF_TOKEN_INVALID", "ok"]);
    expect(await countOf(admin, "openResetTokens")).toBe(0);
  });

  it(`a refresh racing a reset leaves no unrevoked refresh token of the user (repeated ${String(REFRESH_RACE_REPETITIONS)} times)`, async () => {
    const { newLink, newSession, reset, refresh } = world();

    for (let round = 0; round < REFRESH_RACE_REPETITIONS; round += 1) {
      const refreshToken = await newSession();
      const link = await newLink();

      const [refreshed, resetDone] = await Promise.allSettled([refresh(refreshToken), reset(link)]);

      expect(codeOf(resetDone)).toBe("ok");
      expect(["ok", "VF_REFRESH_REUSED", "VF_UNAUTHENTICATED"]).toContain(codeOf(refreshed));
      expect(await countOf(admin, "liveSessions")).toBe(0);
    }
  });

  it("forgot racing a reset and two concurrent forgots: no deadlock, and at most one open token afterwards", async () => {
    const { newLink, forgot, reset } = world();

    for (let round = 0; round < 10; round += 1) {
      const link = await newLink();

      const results = await Promise.allSettled([forgot(), reset(link), forgot()]);

      expect(codeOf(results[0] as PromiseSettledResult<unknown>)).toBe("ok");
      expect(codeOf(results[2] as PromiseSettledResult<unknown>)).toBe("ok");
      expect(["ok", "VF_TOKEN_INVALID"]).toContain(
        codeOf(results[1] as PromiseSettledResult<unknown>),
      );
      expect(await countOf(admin, "openResetTokens")).toBeLessThanOrEqual(1);
    }
  });
});
