import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import type {
  IPurgeExpiredRowsInput,
  IPurgeExpiredRowsResult,
} from "../../application/ports/use-cases/purge-expired-rows.use-case.port.ts";
import { PurgeExpiredRowsJob } from "./purge-expired-rows.job.ts";

const INFO = 30;
const ERROR = 50;

const NOTHING: IPurgeExpiredRowsResult = {
  signupRequests: 0,
  invites: 0,
  emails: 0,
  idempotencyKeys: 0,
  rateLimitCounters: 0,
  outboxEvents: 0,
};

type Step = () => Promise<IPurgeExpiredRowsResult>;

class StubPurgeExpiredRows {
  readonly calls: IPurgeExpiredRowsInput[] = [];
  readonly #script: Step[] = [];

  returns(...results: IPurgeExpiredRowsResult[]): void {
    for (const result of results) {
      this.#script.push(() => Promise.resolve(result));
    }
  }

  rejects(error: Error): void {
    this.#script.push(() => Promise.reject(error));
  }

  pends(): (result: IPurgeExpiredRowsResult) => void {
    let settle: (result: IPurgeExpiredRowsResult) => void = () => undefined;
    const pending = new Promise<IPurgeExpiredRowsResult>((resolve) => {
      settle = resolve;
    });
    this.#script.push(() => pending);
    return settle;
  }

  execute(input: IPurgeExpiredRowsInput): Promise<IPurgeExpiredRowsResult> {
    this.calls.push(input);
    const step = this.#script.shift();
    return step === undefined ? Promise.resolve(NOTHING) : step();
  }
}

const INTERVAL_MS = 3_600_000;
const BATCH_SIZE = 1_000;

describe("PurgeExpiredRowsJob", () => {
  let stub: StubPurgeExpiredRows;
  let destination: CapturedLogDestination;
  let job: PurgeExpiredRowsJob;

  async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    stub = new StubPurgeExpiredRows();
    destination = new CapturedLogDestination();
    job = new PurgeExpiredRowsJob({
      purgeExpiredRows: stub,
      logger: createLogger({ service: "email-worker-test", level: "info", destination }),
      settings: { intervalMs: INTERVAL_MS, batchSize: BATCH_SIZE },
    });
  });

  afterEach(async () => {
    await job.stop();
    vi.useRealTimers();
  });

  describe("schedule", () => {
    it("runs once at start, with the batch size", async () => {
      job.start();
      await advance(0);

      expect(stub.calls).toEqual([{ batchSize: BATCH_SIZE }]);
    });

    it("runs again after one interval and not before", async () => {
      job.start();
      await advance(0);

      await advance(INTERVAL_MS - 1);
      expect(stub.calls).toHaveLength(1);
      await advance(1);
      expect(stub.calls).toHaveLength(2);
    });

    it("keeps running every interval", async () => {
      job.start();
      await advance(INTERVAL_MS * 3);

      expect(stub.calls).toHaveLength(4);
    });

    it("starts no second run while one is still pending", async () => {
      const settle = stub.pends();
      job.start();
      await advance(INTERVAL_MS * 3);
      expect(stub.calls).toHaveLength(1);

      settle(NOTHING);
      await advance(0);
      expect(stub.calls).toHaveLength(1);
      await advance(INTERVAL_MS);
      expect(stub.calls).toHaveLength(2);
    });
  });

  describe("start and stop", () => {
    it("throws when started twice", () => {
      job.start();
      expect(() => {
        job.start();
      }).toThrow(Error);
    });

    it("resolves stop() when it was never started", async () => {
      await expect(job.stop()).resolves.toBeUndefined();
    });

    it("lets stop() be called twice", async () => {
      job.start();
      await advance(0);
      await job.stop();
      await expect(job.stop()).resolves.toBeUndefined();
    });

    it("resolves stop() at once while sleeping and runs no more", async () => {
      job.start();
      await advance(0);

      let stopped = false;
      void job.stop().then(() => {
        stopped = true;
      });
      await advance(0);
      expect(stopped).toBe(true);

      await advance(INTERVAL_MS * 3);
      expect(stub.calls).toHaveLength(1);
    });

    it("waits for the run in progress before stop() resolves", async () => {
      const settle = stub.pends();
      job.start();
      await advance(0);

      let stopped = false;
      void job.stop().then(() => {
        stopped = true;
      });
      await advance(INTERVAL_MS * 3);
      expect(stopped).toBe(false);

      settle(NOTHING);
      await advance(0);
      expect(stopped).toBe(true);
      await advance(INTERVAL_MS * 3);
      expect(stub.calls).toHaveLength(1);
    });
  });

  describe("errors", () => {
    it("logs a DomainError by its code only and runs again next interval", async () => {
      stub.rejects(
        new DomainError(
          "VF_DEPENDENCY_UNAVAILABLE",
          "Delete failed for secret@example.com token=abc",
        ),
      );
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(1);
      const text = destination.lines().join("\n");
      expect(text).toContain("VF_DEPENDENCY_UNAVAILABLE");
      expect(text).not.toContain("secret@example.com");
      expect(text).not.toContain("token=abc");
      expect(text).not.toContain("Delete failed");

      await advance(INTERVAL_MS);
      expect(stub.calls).toHaveLength(2);
    });

    it("logs an unknown error by its class name only and runs again next interval", async () => {
      stub.rejects(new Error("Boom for secret@example.com token=abc"));
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(1);
      const text = destination.lines().join("\n");
      expect(text).toContain("Error");
      expect(text).not.toContain("secret@example.com");
      expect(text).not.toContain("token=abc");
      expect(text).not.toContain("Boom");

      await advance(INTERVAL_MS);
      expect(stub.calls).toHaveLength(2);
    });

    it("does not retry sooner than the interval after a failure", async () => {
      stub.rejects(new Error("down"));
      job.start();
      await advance(0);

      await advance(INTERVAL_MS - 1);

      expect(stub.calls).toHaveLength(1);
    });

    it("logs no info line for a failed run", async () => {
      stub.rejects(new Error("down"));
      job.start();
      await advance(0);

      expect(destination.entries().filter((entry) => entry["level"] === INFO)).toHaveLength(0);
    });
  });

  describe("logging", () => {
    it("logs nothing when a run deleted nothing", async () => {
      job.start();
      await advance(0);

      expect(destination.entries()).toHaveLength(0);
    });

    it("logs one info line with the six counts when a run deleted something", async () => {
      stub.returns({
        signupRequests: 3,
        invites: 0,
        emails: 2,
        idempotencyKeys: 7,
        rateLimitCounters: 5,
        outboxEvents: 4,
      });
      job.start();
      await advance(0);

      const infos = destination.entries().filter((entry) => entry["level"] === INFO);
      expect(infos).toHaveLength(1);
      expect(infos[0]).toMatchObject({
        signupRequests: 3,
        invites: 0,
        emails: 2,
        idempotencyKeys: 7,
        rateLimitCounters: 5,
        outboxEvents: 4,
      });
    });

    it("logs a run that deleted only sent events", async () => {
      stub.returns({ ...NOTHING, outboxEvents: 1 });
      job.start();
      await advance(0);

      const infos = destination.entries().filter((entry) => entry["level"] === INFO);
      expect(infos).toHaveLength(1);
    });

    it("logs a separate line for each run that deleted something", async () => {
      stub.returns({ ...NOTHING, invites: 1 }, { ...NOTHING, emails: 1 });
      job.start();
      await advance(INTERVAL_MS);

      const infos = destination.entries().filter((entry) => entry["level"] === INFO);
      expect(infos).toHaveLength(2);
    });
  });
});
