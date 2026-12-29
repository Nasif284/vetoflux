import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { PrismaRetentionRepository } from "../../../../src/modules/retention/infrastructure/repositories/prisma-retention.repository.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  daysAgo,
  hoursAgo,
  idsOf,
  requireUrl,
  resetRetentionTables,
  rowId,
  seedEmail,
  seedIdempotencyKey,
  seedInvite,
  seedRateLimitWindow,
  seedSignupRequest,
  WORKSPACE_ID,
} from "../retention-seed.ts";
import { insertOutboxRow } from "../../event-relay/outbox-seed.ts";

const SECOND_MS = 1000;

function plus(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

describe("PrismaRetentionRepository (as s4_system)", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let repository: PrismaRetentionRepository;
  let now: Date;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    const system = createPrismaClient(requireUrl(urls, "s4_system"));
    clients.push(admin, system);
    repository = new PrismaRetentionRepository(system);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await resetRetentionTables(admin);
    now = new Date();
  });

  describe("deleteSignupRequestsCreatedBefore", () => {
    it("deletes rows created before the cutoff and keeps one exactly at it and one after it", async () => {
      const cutoff = daysAgo(now, 100);
      await seedSignupRequest(admin, rowId(1), plus(cutoff, -SECOND_MS));
      await seedSignupRequest(admin, rowId(2), cutoff);
      await seedSignupRequest(admin, rowId(3), plus(cutoff, SECOND_MS));

      const deleted = await repository.deleteSignupRequestsCreatedBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "signup_requests")).toEqual([rowId(2), rowId(3)]);
    });

    it("deletes at most the limit", async () => {
      for (let n = 1; n <= 5; n += 1) {
        await seedSignupRequest(admin, rowId(n), daysAgo(now, 100 + n));
      }

      const first = await repository.deleteSignupRequestsCreatedBefore(daysAgo(now, 91), 2);
      const second = await repository.deleteSignupRequestsCreatedBefore(daysAgo(now, 91), 10);

      expect(first).toBe(2);
      expect(second).toBe(3);
      expect(await idsOf(admin, "signup_requests")).toEqual([]);
    });

    it("keeps a row younger than 90 days even when given a cutoff in the future", async () => {
      await seedSignupRequest(admin, rowId(1), daysAgo(now, 10));

      const deleted = await repository.deleteSignupRequestsCreatedBefore(daysAgo(now, -1), 100);

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "signup_requests")).toEqual([rowId(1)]);
    });
  });

  describe("deleteInvitesFinishedBefore", () => {
    it("deletes accepted invites by accepted_at, keeping one exactly at the cutoff", async () => {
      const cutoff = daysAgo(now, 100);
      const longExpired = daysAgo(now, 120);
      await seedInvite(admin, rowId(1), {
        expiresAt: longExpired,
        acceptedAt: plus(cutoff, -SECOND_MS),
      });
      await seedInvite(admin, rowId(2), { expiresAt: longExpired, acceptedAt: cutoff });
      await seedInvite(admin, rowId(3), {
        expiresAt: longExpired,
        acceptedAt: plus(cutoff, SECOND_MS),
      });

      const deleted = await repository.deleteInvitesFinishedBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "invites")).toEqual([rowId(2), rowId(3)]);
    });

    it("deletes unaccepted invites by expires_at, keeping one exactly at the cutoff", async () => {
      const cutoff = daysAgo(now, 100);
      await seedInvite(admin, rowId(1), { expiresAt: plus(cutoff, -SECOND_MS), acceptedAt: null });
      await seedInvite(admin, rowId(2), { expiresAt: cutoff, acceptedAt: null });
      await seedInvite(admin, rowId(3), { expiresAt: plus(cutoff, SECOND_MS), acceptedAt: null });
      await seedInvite(admin, rowId(4), { expiresAt: daysAgo(now, -5), acceptedAt: null });

      const deleted = await repository.deleteInvitesFinishedBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "invites")).toEqual([rowId(2), rowId(3), rowId(4)]);
    });

    it("keeps an invite accepted recently even though it expired long ago", async () => {
      await seedInvite(admin, rowId(1), {
        expiresAt: daysAgo(now, 200),
        acceptedAt: daysAgo(now, 1),
      });

      const deleted = await repository.deleteInvitesFinishedBefore(daysAgo(now, 100), 100);

      expect(deleted).toBe(0);
    });

    it("deletes at most the limit", async () => {
      for (let n = 1; n <= 3; n += 1) {
        await seedInvite(admin, rowId(n), { expiresAt: daysAgo(now, 100 + n), acceptedAt: null });
      }

      const deleted = await repository.deleteInvitesFinishedBefore(daysAgo(now, 50), 2);

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "invites")).toHaveLength(1);
    });

    it("keeps an invite finished less than 30 days ago even when given a cutoff in the future", async () => {
      await seedInvite(admin, rowId(1), { expiresAt: daysAgo(now, 5), acceptedAt: null });
      await seedInvite(admin, rowId(2), {
        expiresAt: daysAgo(now, 40),
        acceptedAt: daysAgo(now, 5),
      });

      const deleted = await repository.deleteInvitesFinishedBefore(daysAgo(now, -1), 100);

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "invites")).toEqual([rowId(1), rowId(2)]);
    });
  });

  describe("deleteEmailsFinishedBefore", () => {
    it("deletes sent emails by sent_at, keeping one exactly at the cutoff", async () => {
      const cutoff = daysAgo(now, 100);
      const old = daysAgo(now, 120);
      await seedEmail(admin, rowId(1), {
        status: "sent",
        sentAt: plus(cutoff, -SECOND_MS),
        nextAttemptAt: old,
      });
      await seedEmail(admin, rowId(2), { status: "sent", sentAt: cutoff, nextAttemptAt: old });
      await seedEmail(admin, rowId(3), {
        status: "sent",
        sentAt: plus(cutoff, SECOND_MS),
        nextAttemptAt: old,
      });

      const deleted = await repository.deleteEmailsFinishedBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(2), rowId(3)]);
    });

    it("deletes failed emails by next_attempt_at, keeping one exactly at the cutoff", async () => {
      const cutoff = daysAgo(now, 100);
      await seedEmail(admin, rowId(1), {
        status: "failed",
        nextAttemptAt: plus(cutoff, -SECOND_MS),
      });
      await seedEmail(admin, rowId(2), { status: "failed", nextAttemptAt: cutoff });
      await seedEmail(admin, rowId(3), {
        status: "failed",
        nextAttemptAt: plus(cutoff, SECOND_MS),
      });

      const deleted = await repository.deleteEmailsFinishedBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(2), rowId(3)]);
    });

    it("never deletes a queued email, however old", async () => {
      await seedEmail(admin, rowId(1), { status: "queued", nextAttemptAt: daysAgo(now, 400) });

      const deleted = await repository.deleteEmailsFinishedBefore(daysAgo(now, 100), 100);

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "email_outbox")).toEqual([rowId(1)]);
    });

    it("deletes at most the limit", async () => {
      for (let n = 1; n <= 3; n += 1) {
        await seedEmail(admin, rowId(n), {
          status: "failed",
          nextAttemptAt: daysAgo(now, 100 + n),
        });
      }

      const deleted = await repository.deleteEmailsFinishedBefore(daysAgo(now, 50), 2);

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "email_outbox")).toHaveLength(1);
    });

    it("keeps an email finished less than 30 days ago even when given a cutoff in the future", async () => {
      await seedEmail(admin, rowId(1), {
        status: "sent",
        sentAt: daysAgo(now, 5),
        nextAttemptAt: daysAgo(now, 5),
      });
      await seedEmail(admin, rowId(2), { status: "failed", nextAttemptAt: daysAgo(now, 5) });

      const deleted = await repository.deleteEmailsFinishedBefore(daysAgo(now, -1), 100);

      expect(deleted).toBe(0);
    });
  });

  describe("deleteIdempotencyKeysExpiredBefore", () => {
    it("deletes keys that expired before the cutoff, keeping one exactly at it", async () => {
      const cutoff = daysAgo(now, 2);
      await seedIdempotencyKey(admin, rowId(1), plus(cutoff, -SECOND_MS));
      await seedIdempotencyKey(admin, rowId(2), cutoff);
      await seedIdempotencyKey(admin, rowId(3), plus(cutoff, SECOND_MS));
      await seedIdempotencyKey(admin, rowId(4), hoursAgo(now, -1));

      const deleted = await repository.deleteIdempotencyKeysExpiredBefore(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "idempotency_keys")).toEqual([rowId(2), rowId(3), rowId(4)]);
    });

    it("deletes at most the limit", async () => {
      for (let n = 1; n <= 3; n += 1) {
        await seedIdempotencyKey(admin, rowId(n), hoursAgo(now, 5 + n));
      }

      const deleted = await repository.deleteIdempotencyKeysExpiredBefore(now, 2);

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "idempotency_keys")).toHaveLength(1);
    });

    it("keeps a key that has not expired even when given a cutoff in the future", async () => {
      await seedIdempotencyKey(admin, rowId(1), hoursAgo(now, -5));

      const deleted = await repository.deleteIdempotencyKeysExpiredBefore(daysAgo(now, -2), 100);

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "idempotency_keys")).toEqual([rowId(1)]);
    });
  });

  describe("deleteRateLimitWindowsStartedBefore", () => {
    it("rate-limit clean-up deletes only expired windows", async () => {
      await seedRateLimitWindow(admin, 1, daysAgo(now, 2));
      await seedRateLimitWindow(admin, 2, plus(daysAgo(now, 1), -60 * SECOND_MS));
      await seedRateLimitWindow(admin, 3, hoursAgo(now, 23));
      await seedRateLimitWindow(admin, 4, now);

      const deleted = await repository.deleteRateLimitWindowsStartedBefore(daysAgo(now, 1), 10);

      expect(deleted).toBe(2);
      const remaining = await admin.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM rate_limit_counters`;
      expect(remaining[0]?.n).toBe(2);
    });

    it("stops at the limit", async () => {
      await seedRateLimitWindow(admin, 1, daysAgo(now, 2));
      await seedRateLimitWindow(admin, 2, daysAgo(now, 3));
      await seedRateLimitWindow(admin, 3, daysAgo(now, 4));

      const deleted = await repository.deleteRateLimitWindowsStartedBefore(daysAgo(now, 1), 2);

      expect(deleted).toBe(2);
      const remaining = await admin.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM rate_limit_counters`;
      expect(remaining[0]?.n).toBe(1);
    });
  });

  describe("deleteOutboxEventsPublishedBefore", () => {
    const seedEvent = (n: number, sentDaysAgo: number | null): Promise<number> =>
      insertOutboxRow(admin, {
        id: rowId(n),
        workspaceId: WORKSPACE_ID,
        createdAt: "2026-01-01T00:00:00Z",
        sentDaysAgo,
      });

    it("deletes events sent more than 7 days ago and never an unsent one", async () => {
      await seedEvent(1, 8);
      await seedEvent(2, 6);
      await seedEvent(3, null);

      const deleted = await repository.deleteOutboxEventsPublishedBefore(daysAgo(now, 7), 100);

      expect(deleted).toBe(1);
      expect(await idsOf(admin, "outbox_events")).toEqual([rowId(2), rowId(3)]);
    });

    it("deletes at most the limit", async () => {
      for (let n = 1; n <= 3; n += 1) {
        await seedEvent(n, 10 + n);
      }

      const deleted = await repository.deleteOutboxEventsPublishedBefore(daysAgo(now, 7), 2);

      expect(deleted).toBe(2);
      expect(await idsOf(admin, "outbox_events")).toHaveLength(1);
    });

    it("keeps an event sent less than 7 days ago even when given a cutoff in the future", async () => {
      await seedEvent(1, 6);
      await seedEvent(2, null);

      const deleted = await repository.deleteOutboxEventsPublishedBefore(daysAgo(now, -1), 100);

      expect(deleted).toBe(0);
      expect(await idsOf(admin, "outbox_events")).toEqual([rowId(1), rowId(2)]);
    });
  });
});
