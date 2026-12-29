import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryRetentionRepository } from "../../../../../test/fakes/retention/repositories/in-memory-retention.repository.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { RetentionPolicy } from "../../domain/services/retention-policy.ts";
import { PurgeExpiredRowsUseCase } from "./purge-expired-rows.use-case.ts";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const CUTOFFS = new RetentionPolicy().cutoffs(NOW);

function before(cutoff: Date, ms = 1): Date {
  return new Date(cutoff.getTime() - ms);
}

function after(cutoff: Date, ms = 1): Date {
  return new Date(cutoff.getTime() + ms);
}

class CountingClock {
  reads = 0;

  now(): Date {
    this.reads += 1;
    return new Date(NOW.getTime() + this.reads * DAY_MS);
  }
}

function setup() {
  const retention = new InMemoryRetentionRepository();
  const useCase = new PurgeExpiredRowsUseCase({
    retention,
    policy: new RetentionPolicy(),
    clock: new FixedClock(NOW),
  });
  return { retention, useCase };
}

describe("PurgeExpiredRows", () => {
  describe("what it deletes", () => {
    it("deletes sign-up requests older than the cutoff and keeps one exactly at it", async () => {
      const { retention, useCase } = setup();
      retention.addSignupRequest({ createdAt: before(CUTOFFS.signupRequestsCreatedBefore) });
      retention.addSignupRequest({ createdAt: CUTOFFS.signupRequestsCreatedBefore });
      retention.addSignupRequest({ createdAt: after(CUTOFFS.signupRequestsCreatedBefore) });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.signupRequests).toBe(1);
      expect(retention.remaining().signupRequests).toBe(2);
    });

    it("deletes an invite accepted before the cutoff and keeps one accepted exactly at it", async () => {
      const { retention, useCase } = setup();
      const old = before(CUTOFFS.invitesFinishedBefore, 5 * DAY_MS);
      retention.addInvite({ expiresAt: old, acceptedAt: before(CUTOFFS.invitesFinishedBefore) });
      retention.addInvite({ expiresAt: old, acceptedAt: CUTOFFS.invitesFinishedBefore });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.invites).toBe(1);
      expect(retention.remaining().invites).toBe(1);
    });

    it("deletes an unaccepted invite that expired before the cutoff and keeps one exactly at it", async () => {
      const { retention, useCase } = setup();
      retention.addInvite({ expiresAt: before(CUTOFFS.invitesFinishedBefore), acceptedAt: null });
      retention.addInvite({ expiresAt: CUTOFFS.invitesFinishedBefore, acceptedAt: null });
      retention.addInvite({ expiresAt: after(NOW, DAY_MS), acceptedAt: null });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.invites).toBe(1);
      expect(retention.remaining().invites).toBe(2);
    });

    it("keeps an invite accepted recently even though it expired long ago", async () => {
      const { retention, useCase } = setup();
      retention.addInvite({
        expiresAt: before(CUTOFFS.invitesFinishedBefore, 10 * DAY_MS),
        acceptedAt: after(CUTOFFS.invitesFinishedBefore, DAY_MS),
      });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.invites).toBe(0);
      expect(retention.remaining().invites).toBe(1);
    });

    it("deletes a sent email by sent_at and keeps one sent exactly at the cutoff", async () => {
      const { retention, useCase } = setup();
      const longAgo = before(CUTOFFS.emailsFinishedBefore, 20 * DAY_MS);
      retention.addEmail({
        status: "sent",
        sentAt: before(CUTOFFS.emailsFinishedBefore),
        nextAttemptAt: longAgo,
      });
      retention.addEmail({
        status: "sent",
        sentAt: CUTOFFS.emailsFinishedBefore,
        nextAttemptAt: longAgo,
      });
      retention.addEmail({
        status: "sent",
        sentAt: after(CUTOFFS.emailsFinishedBefore),
        nextAttemptAt: longAgo,
      });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.emails).toBe(1);
      expect(retention.remaining().emails).toBe(2);
    });

    it("deletes a failed email by next_attempt_at and keeps one exactly at the cutoff", async () => {
      const { retention, useCase } = setup();
      retention.addEmail({
        status: "failed",
        sentAt: null,
        nextAttemptAt: before(CUTOFFS.emailsFinishedBefore),
      });
      retention.addEmail({
        status: "failed",
        sentAt: null,
        nextAttemptAt: CUTOFFS.emailsFinishedBefore,
      });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.emails).toBe(1);
      expect(retention.remaining().emails).toBe(1);
    });

    it("never deletes a queued email, however old", async () => {
      const { retention, useCase } = setup();
      const veryOld = new Date("2020-01-01T00:00:00.000Z");
      retention.addEmail({ status: "queued", sentAt: null, nextAttemptAt: veryOld });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.emails).toBe(0);
      expect(retention.remainingEmails().map((email) => email.status)).toEqual(["queued"]);
    });

    it("deletes an idempotency key that expired before now and keeps one expiring exactly now", async () => {
      const { retention, useCase } = setup();
      retention.addIdempotencyKey({ expiresAt: before(CUTOFFS.idempotencyKeysExpiredBefore) });
      retention.addIdempotencyKey({ expiresAt: CUTOFFS.idempotencyKeysExpiredBefore });
      retention.addIdempotencyKey({ expiresAt: after(NOW, DAY_MS) });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.idempotencyKeys).toBe(1);
      expect(retention.remaining().idempotencyKeys).toBe(2);
    });

    it("deletes rate-limit windows started before the cutoff and keeps one exactly at it", async () => {
      const { retention, useCase } = setup();
      retention.addRateLimitWindow({ windowStart: before(CUTOFFS.rateLimitWindowsStartedBefore) });
      retention.addRateLimitWindow({ windowStart: CUTOFFS.rateLimitWindowsStartedBefore });
      retention.addRateLimitWindow({ windowStart: after(CUTOFFS.rateLimitWindowsStartedBefore) });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.rateLimitCounters).toBe(1);
      expect(retention.remaining().rateLimitCounters).toBe(2);
    });

    it("deletes events sent before the cutoff and keeps one exactly at it", async () => {
      const { retention, useCase } = setup();
      retention.addOutboxEvent({ publishedAt: before(CUTOFFS.outboxEventsPublishedBefore) });
      retention.addOutboxEvent({ publishedAt: CUTOFFS.outboxEventsPublishedBefore });
      retention.addOutboxEvent({ publishedAt: after(CUTOFFS.outboxEventsPublishedBefore) });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.outboxEvents).toBe(1);
      expect(retention.remaining().outboxEvents).toBe(2);
    });

    it("never deletes an event that was not sent", async () => {
      const { retention, useCase } = setup();
      retention.addOutboxEvent({ publishedAt: null });

      const result = await useCase.execute({ batchSize: 100 });

      expect(result.outboxEvents).toBe(0);
      expect(retention.remaining().outboxEvents).toBe(1);
    });

    it("returns zero for every table when nothing is old enough", async () => {
      const { useCase } = setup();

      await expect(useCase.execute({ batchSize: 100 })).resolves.toEqual({
        signupRequests: 0,
        invites: 0,
        emails: 0,
        idempotencyKeys: 0,
        rateLimitCounters: 0,
        outboxEvents: 0,
      });
    });

    it("returns the count deleted from each table", async () => {
      const { retention, useCase } = setup();
      for (let i = 0; i < 3; i += 1) {
        retention.addSignupRequest({
          createdAt: before(CUTOFFS.signupRequestsCreatedBefore, DAY_MS),
        });
      }
      for (let i = 0; i < 2; i += 1) {
        retention.addInvite({
          expiresAt: before(CUTOFFS.invitesFinishedBefore, DAY_MS),
          acceptedAt: null,
        });
      }
      retention.addEmail({
        status: "sent",
        sentAt: before(CUTOFFS.emailsFinishedBefore, DAY_MS),
        nextAttemptAt: before(CUTOFFS.emailsFinishedBefore, DAY_MS),
      });
      for (let i = 0; i < 4; i += 1) {
        retention.addIdempotencyKey({ expiresAt: before(NOW, DAY_MS) });
      }
      for (let i = 0; i < 6; i += 1) {
        retention.addRateLimitWindow({
          windowStart: before(CUTOFFS.rateLimitWindowsStartedBefore, DAY_MS),
        });
      }
      for (let i = 0; i < 5; i += 1) {
        retention.addOutboxEvent({
          publishedAt: before(CUTOFFS.outboxEventsPublishedBefore, DAY_MS),
        });
      }

      await expect(useCase.execute({ batchSize: 100 })).resolves.toEqual({
        signupRequests: 3,
        invites: 2,
        emails: 1,
        idempotencyKeys: 4,
        rateLimitCounters: 6,
        outboxEvents: 5,
      });
    });
  });

  describe("cutoffs", () => {
    it("asks each table for its own cutoff from the policy", async () => {
      const { retention, useCase } = setup();

      await useCase.execute({ batchSize: 100 });

      expect(retention.callsTo("deleteSignupRequestsCreatedBefore")[0]?.cutoff).toEqual(
        CUTOFFS.signupRequestsCreatedBefore,
      );
      expect(retention.callsTo("deleteInvitesFinishedBefore")[0]?.cutoff).toEqual(
        CUTOFFS.invitesFinishedBefore,
      );
      expect(retention.callsTo("deleteEmailsFinishedBefore")[0]?.cutoff).toEqual(
        CUTOFFS.emailsFinishedBefore,
      );
      expect(retention.callsTo("deleteIdempotencyKeysExpiredBefore")[0]?.cutoff).toEqual(
        CUTOFFS.idempotencyKeysExpiredBefore,
      );
      expect(retention.callsTo("deleteRateLimitWindowsStartedBefore")[0]?.cutoff).toEqual(
        CUTOFFS.rateLimitWindowsStartedBefore,
      );
      expect(retention.callsTo("deleteOutboxEventsPublishedBefore")[0]?.cutoff).toEqual(
        CUTOFFS.outboxEventsPublishedBefore,
      );
    });

    it("reads the clock once per run, so a long run uses one point in time", async () => {
      const retention = new InMemoryRetentionRepository();
      for (let i = 0; i < 5; i += 1) {
        retention.addSignupRequest({
          createdAt: before(CUTOFFS.signupRequestsCreatedBefore, DAY_MS),
        });
      }
      const clock = new CountingClock();
      const useCase = new PurgeExpiredRowsUseCase({
        retention,
        policy: new RetentionPolicy(),
        clock,
      });

      await useCase.execute({ batchSize: 2 });

      expect(clock.reads).toBe(1);
      const cutoffs = new Set(
        retention.calls.map((call) => `${call.method}:${call.cutoff.toISOString()}`),
      );
      expect(cutoffs.size).toBe(6);
    });
  });

  describe("batches", () => {
    it("passes the batch size as the limit of every call", async () => {
      const { retention, useCase } = setup();

      await useCase.execute({ batchSize: 250 });

      expect(retention.calls).toHaveLength(6);
      expect(retention.calls.every((call) => call.limit === 250)).toBe(true);
    });

    it("calls repeatedly until a call deletes fewer than the batch size", async () => {
      const { retention, useCase } = setup();
      for (let i = 0; i < 5; i += 1) {
        retention.addSignupRequest({
          createdAt: before(CUTOFFS.signupRequestsCreatedBefore, DAY_MS),
        });
      }

      const result = await useCase.execute({ batchSize: 2 });

      expect(retention.callsTo("deleteSignupRequestsCreatedBefore")).toHaveLength(3);
      expect(result.signupRequests).toBe(5);
      expect(retention.remaining().signupRequests).toBe(0);
    });

    it("makes one more call when the rows are an exact multiple of the batch size", async () => {
      const { retention, useCase } = setup();
      for (let i = 0; i < 4; i += 1) {
        retention.addIdempotencyKey({ expiresAt: before(NOW, DAY_MS) });
      }

      const result = await useCase.execute({ batchSize: 2 });

      expect(retention.callsTo("deleteIdempotencyKeysExpiredBefore")).toHaveLength(3);
      expect(result.idempotencyKeys).toBe(4);
    });

    it("drains rate-limit windows in batches", async () => {
      const { retention, useCase } = setup();
      for (let i = 0; i < 5; i += 1) {
        retention.addRateLimitWindow({
          windowStart: before(CUTOFFS.rateLimitWindowsStartedBefore, DAY_MS),
        });
      }

      const result = await useCase.execute({ batchSize: 2 });

      expect(retention.callsTo("deleteRateLimitWindowsStartedBefore")).toHaveLength(3);
      expect(result.rateLimitCounters).toBe(5);
      expect(retention.remaining().rateLimitCounters).toBe(0);
    });

    it("makes a single call for a table when the first call deletes fewer than the batch size", async () => {
      const { retention, useCase } = setup();
      retention.addIdempotencyKey({ expiresAt: before(NOW, DAY_MS) });

      await useCase.execute({ batchSize: 1000 });

      expect(retention.callsTo("deleteIdempotencyKeysExpiredBefore")).toHaveLength(1);
    });

    it("loops over several batches for every table and sums the counts", async () => {
      const { retention, useCase } = setup();
      for (let i = 0; i < 3; i += 1) {
        retention.addInvite({
          expiresAt: before(CUTOFFS.invitesFinishedBefore, DAY_MS),
          acceptedAt: null,
        });
        retention.addEmail({
          status: "failed",
          sentAt: null,
          nextAttemptAt: before(CUTOFFS.emailsFinishedBefore, DAY_MS),
        });
      }

      const result = await useCase.execute({ batchSize: 2 });

      expect(result.invites).toBe(3);
      expect(result.emails).toBe(3);
      expect(retention.remaining()).toEqual({
        signupRequests: 0,
        invites: 0,
        emails: 0,
        idempotencyKeys: 0,
        rateLimitCounters: 0,
        outboxEvents: 0,
      });
    });
  });

  describe("batch size", () => {
    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "refuses %s with VF_VALIDATION_FAILED before any call",
      async (batchSize) => {
        const { retention, useCase } = setup();

        const failure = await useCase.execute({ batchSize }).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(DomainError);
        expect(failure).toMatchObject({ code: "VF_VALIDATION_FAILED" });
        expect(retention.calls).toEqual([]);
      },
    );

    it("accepts a batch size of 1", async () => {
      const { retention, useCase } = setup();
      retention.addSignupRequest({
        createdAt: before(CUTOFFS.signupRequestsCreatedBefore, DAY_MS),
      });
      retention.addSignupRequest({
        createdAt: before(CUTOFFS.signupRequestsCreatedBefore, DAY_MS),
      });

      const result = await useCase.execute({ batchSize: 1 });

      expect(result.signupRequests).toBe(2);
    });
  });

  describe("failures", () => {
    it("passes a repository failure on unchanged", async () => {
      const { retention, useCase } = setup();
      const failure = new Error("database is down");
      retention.failWith("deleteSignupRequestsCreatedBefore", failure);

      await expect(useCase.execute({ batchSize: 10 })).rejects.toBe(failure);
    });

    it("does not attempt the later tables after a failure", async () => {
      const { retention, useCase } = setup();
      retention.failWith("deleteInvitesFinishedBefore", new Error("database is down"));

      await expect(useCase.execute({ batchSize: 10 })).rejects.toThrow("database is down");

      expect(retention.callsTo("deleteSignupRequestsCreatedBefore")).toHaveLength(1);
      expect(retention.callsTo("deleteInvitesFinishedBefore")).toHaveLength(1);
      expect(retention.callsTo("deleteEmailsFinishedBefore")).toHaveLength(0);
      expect(retention.callsTo("deleteIdempotencyKeysExpiredBefore")).toHaveLength(0);
      expect(retention.callsTo("deleteRateLimitWindowsStartedBefore")).toHaveLength(0);
      expect(retention.callsTo("deleteOutboxEventsPublishedBefore")).toHaveLength(0);
    });
  });
});
