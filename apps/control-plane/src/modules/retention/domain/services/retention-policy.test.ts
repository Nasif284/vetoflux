import { describe, expect, it } from "vitest";
import { RetentionPolicy } from "./retention-policy.ts";

const NOW = new Date("2026-12-10T12:00:00.000Z");

describe("RetentionPolicy", () => {
  it("cuts sign-up requests off 90 days before now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).signupRequestsCreatedBefore).toEqual(
      new Date("2026-09-11T12:00:00.000Z"),
    );
  });

  it("cuts finished invites off 30 days before now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).invitesFinishedBefore).toEqual(
      new Date("2026-11-10T12:00:00.000Z"),
    );
  });

  it("cuts finished emails off 30 days before now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).emailsFinishedBefore).toEqual(
      new Date("2026-11-10T12:00:00.000Z"),
    );
  });

  it("cuts idempotency keys off at now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).idempotencyKeysExpiredBefore).toEqual(NOW);
  });

  it("cuts rate-limit windows off 1 day before now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).rateLimitWindowsStartedBefore).toEqual(
      new Date("2026-12-09T12:00:00.000Z"),
    );
  });

  it("cuts sent outbox events off 7 days before now", () => {
    expect(new RetentionPolicy().cutoffs(NOW).outboxEventsPublishedBefore).toEqual(
      new Date("2026-12-03T12:00:00.000Z"),
    );
  });

  it("does not change the date it is given", () => {
    const now = new Date(NOW.getTime());

    new RetentionPolicy().cutoffs(now);

    expect(now.getTime()).toBe(NOW.getTime());
  });

  it("returns dates that are not the date it was given", () => {
    const cutoffs = new RetentionPolicy().cutoffs(NOW);

    expect(cutoffs.idempotencyKeysExpiredBefore).not.toBe(NOW);
  });
});
