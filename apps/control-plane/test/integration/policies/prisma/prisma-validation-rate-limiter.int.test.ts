import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { PrismaValidationRateLimiter } from "../../../../src/modules/policies/infrastructure/services/prisma/prisma-validation-rate-limiter.ts";
import { PrismaConnectionRateLimiter } from "../../../../src/modules/upstreams/infrastructure/services/prisma/prisma-connection-rate-limiter.ts";
import { SharedErrors } from "../../../../src/shared/domain/errors/shared.errors.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaRateLimiter } from "../../../../src/shared/infrastructure/prisma/prisma-rate-limiter.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
} from "../../upstreams/upstreams-seed.ts";

const LIMIT = 10;
const WINDOW_MS = 60_000;

const workspaceA = WorkspaceId.create(WORKSPACE_A);
const workspaceB = WorkspaceId.create(WORKSPACE_B);
const userA = UserId.create(USER_A);
const userB = UserId.create(USER_B);
const clock = { now: () => new Date() };

// The windows are whole minutes, so a test started near the end of one would be split in two.
async function awaitRoomInWindow(): Promise<void> {
  const left = WINDOW_MS - (Date.now() % WINDOW_MS);
  if (left < 5000) {
    await new Promise((resolve) => setTimeout(resolve, left + 500));
  }
}

describe("PrismaValidationRateLimiter", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let limiter: PrismaValidationRateLimiter;
  let connectionLimiter: PrismaConnectionRateLimiter;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
    limiter = new PrismaValidationRateLimiter(new PrismaRateLimiter(app, clock));
    connectionLimiter = new PrismaConnectionRateLimiter(new PrismaRateLimiter(app, clock));
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await awaitRoomInWindow();
    await admin.$executeRaw`TRUNCATE rate_limit_counters`;
  });

  async function hitTimes(
    times: number,
    workspaceId: WorkspaceId,
    userId = userA,
  ): Promise<boolean[]> {
    const allowed: boolean[] = [];
    for (let n = 0; n < times; n += 1) {
      allowed.push((await limiter.hit({ workspaceId, userId })).allowed);
    }
    return allowed;
  }

  it("allows 10 validations in a minute and refuses the 11th with a retry time", async () => {
    expect(await hitTimes(LIMIT, workspaceA)).toEqual(Array(LIMIT).fill(true));

    const refused = await limiter.hit({ workspaceId: workspaceA, userId: userA });

    expect(refused.allowed).toBe(false);
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(WINDOW_MS / 1000);
  });

  it("counts each workspace apart", async () => {
    await hitTimes(LIMIT + 1, workspaceA);

    expect((await limiter.hit({ workspaceId: workspaceB, userId: userA })).allowed).toBe(true);
    expect((await limiter.hit({ workspaceId: workspaceA, userId: userA })).allowed).toBe(false);
  });

  it("allows a user 20 validations over all workspaces, and other users get through", async () => {
    await hitTimes(LIMIT, workspaceA);
    await hitTimes(LIMIT, workspaceB);
    const third = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8fcc");

    expect(await hitTimes(3, third)).toEqual([false, false, false]);
    expect(await hitTimes(LIMIT, third, userB)).toEqual(Array(LIMIT).fill(true));
  });

  it("does not use up the upstream connection limit", async () => {
    await hitTimes(LIMIT, workspaceA);
    await hitTimes(LIMIT, workspaceB);

    const answer = await connectionLimiter.hit({ workspaceId: workspaceA, userId: userA });

    expect(answer.allowed).toBe(true);
  });

  it("is not used up by upstream connections", async () => {
    for (const workspaceId of [workspaceA, workspaceB]) {
      for (let n = 0; n < LIMIT; n += 1) {
        await connectionLimiter.hit({ workspaceId, userId: userA });
      }
    }

    expect((await limiter.hit({ workspaceId: workspaceA, userId: userA })).allowed).toBe(true);
  });

  it("rejects with rateLimiterUnavailable, never allowed, when the database is unreachable", async () => {
    const url = new URL(requireUrl(urls, "s4_app"));
    url.port = "1";
    const broken = new PrismaValidationRateLimiter(
      new PrismaRateLimiter(connect(url.toString(), 1), clock),
    );

    const error = await rejectionOf(broken.hit({ workspaceId: workspaceA, userId: userA }));

    expect(isDomainError(error)).toBe(true);
    expect(error).toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
      message: SharedErrors.rateLimiterUnavailable(null).message,
    });
  });
});
