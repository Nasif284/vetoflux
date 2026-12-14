import { DomainError } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import type {
  DeliverQueuedEmailsInput,
  DeliverQueuedEmailsResult,
} from "../../application/ports/use-cases/deliver-queued-emails.use-case.port.ts";
import { DeliverQueuedEmailsJob } from "./deliver-queued-emails.job.ts";

const INFO = 30;
const ERROR = 50;

const NOTHING: DeliverQueuedEmailsResult = { sent: 0, retried: 0, failed: 0, linkOffOrigin: 0 };
const ONE_SENT: DeliverQueuedEmailsResult = { sent: 1, retried: 0, failed: 0, linkOffOrigin: 0 };
const ONE_RETRIED: DeliverQueuedEmailsResult = { sent: 0, retried: 1, failed: 0, linkOffOrigin: 0 };

type Step = () => Promise<DeliverQueuedEmailsResult>;

// Plays the scripted steps in order; once the script runs out, nothing is due.
class StubDeliverQueuedEmails {
  readonly calls: DeliverQueuedEmailsInput[] = [];
  readonly #script: Step[] = [];

  returns(...results: DeliverQueuedEmailsResult[]): void {
    for (const result of results) {
      this.#script.push(() => Promise.resolve(result));
    }
  }

  rejects(error: Error): void {
    this.#script.push(() => Promise.reject(error));
  }

  // The returned function settles the call that is waiting.
  pends(): (result: DeliverQueuedEmailsResult) => void {
    let settle: (result: DeliverQueuedEmailsResult) => void = () => undefined;
    const pending = new Promise<DeliverQueuedEmailsResult>((resolve) => {
      settle = resolve;
    });
    this.#script.push(() => pending);
    return settle;
  }

  execute(input: DeliverQueuedEmailsInput): Promise<DeliverQueuedEmailsResult> {
    this.calls.push(input);
    const step = this.#script.shift();
    return step === undefined ? Promise.resolve(NOTHING) : step();
  }
}

const POLL_MS = 1_000;
const MAX_BACKOFF_MS = 3_500;

describe("DeliverQueuedEmailsJob", () => {
  let stub: StubDeliverQueuedEmails;
  let destination: CapturedLogDestination;
  let job: DeliverQueuedEmailsJob;

  function buildJob(batchSize: number): DeliverQueuedEmailsJob {
    return new DeliverQueuedEmailsJob({
      deliverQueuedEmails: stub,
      logger: createLogger({ service: "email-worker-test", level: "info", destination }),
      settings: { batchSize, pollIntervalMs: POLL_MS, maxBackoffMs: MAX_BACKOFF_MS },
    });
  }

  async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    stub = new StubDeliverQueuedEmails();
    destination = new CapturedLogDestination();
    job = buildJob(3);
  });

  afterEach(async () => {
    await job.stop();
    vi.useRealTimers();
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

    it("resolves stop() at once while the loop sleeps and makes no further call", async () => {
      job.start();
      await advance(0);
      expect(stub.calls).toHaveLength(1);

      let stopped = false;
      void job.stop().then(() => {
        stopped = true;
      });
      await advance(0);
      expect(stopped).toBe(true);

      await advance(POLL_MS * 10);
      expect(stub.calls).toHaveLength(1);
    });

    it("waits for the email in flight before stop() resolves", async () => {
      const settle = stub.pends();
      job.start();
      await advance(0);

      let stopped = false;
      void job.stop().then(() => {
        stopped = true;
      });
      await advance(POLL_MS * 10);
      expect(stopped).toBe(false);

      settle(ONE_SENT);
      await advance(0);
      expect(stopped).toBe(true);
    });

    it("stops claiming between emails even when the batch is not finished", async () => {
      const settle = stub.pends();
      job.start();
      await advance(0);
      const stopping = job.stop();

      settle(ONE_SENT);
      await stopping;
      await advance(POLL_MS * 10);

      expect(stub.calls).toHaveLength(1);
    });
  });

  describe("errors", () => {
    it("logs a DomainError by its code only and keeps running", async () => {
      stub.rejects(
        new DomainError(
          "VF_DEPENDENCY_UNAVAILABLE",
          "Send failed for secret@example.com https://app/invite#token=abc",
        ),
      );
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(1);
      const text = destination.lines().join("\n");
      expect(text).toContain("VF_DEPENDENCY_UNAVAILABLE");
      expect(text).not.toContain("secret@example.com");
      expect(text).not.toContain("https://app/invite");
      expect(text).not.toContain("token=abc");
      expect(text).not.toContain("Send failed");

      await advance(POLL_MS);
      expect(stub.calls).toHaveLength(2);
    });

    it("logs an unknown error by its class name only and keeps running", async () => {
      stub.rejects(new Error("Boom for secret@example.com https://app/invite#token=abc"));
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(1);
      const text = destination.lines().join("\n");
      expect(text).toContain("Error");
      expect(text).not.toContain("secret@example.com");
      expect(text).not.toContain("https://app/invite");
      expect(text).not.toContain("token=abc");
      expect(text).not.toContain("Boom");

      await advance(POLL_MS);
      expect(stub.calls).toHaveLength(2);
    });

    it("doubles the wait on each consecutive failure, caps it, and resets after a success", async () => {
      stub.rejects(new Error("one"));
      stub.rejects(new Error("two"));
      stub.rejects(new Error("three"));
      stub.rejects(new Error("four"));
      // The fifth call succeeds with nothing due; the loop is back to the normal interval.
      job.start();
      await advance(0);
      expect(stub.calls).toHaveLength(1);

      // Waits: 1000, 2000, then 4000 capped to 3500, then 3500 again.
      await advance(POLL_MS - 1);
      expect(stub.calls).toHaveLength(1);
      await advance(1);
      expect(stub.calls).toHaveLength(2);

      await advance(2 * POLL_MS - 1);
      expect(stub.calls).toHaveLength(2);
      await advance(1);
      expect(stub.calls).toHaveLength(3);

      await advance(MAX_BACKOFF_MS - 1);
      expect(stub.calls).toHaveLength(3);
      await advance(1);
      expect(stub.calls).toHaveLength(4);

      await advance(MAX_BACKOFF_MS - 1);
      expect(stub.calls).toHaveLength(4);
      await advance(1);
      expect(stub.calls).toHaveLength(5);

      await advance(POLL_MS - 1);
      expect(stub.calls).toHaveLength(5);
      await advance(1);
      expect(stub.calls).toHaveLength(6);
    });
  });

  describe("batches", () => {
    it("starts no second call while one is pending", async () => {
      const settle = stub.pends();
      job.start();
      await advance(0);
      await advance(POLL_MS * 10);
      expect(stub.calls).toHaveLength(1);

      settle(NOTHING);
      await advance(0);
      expect(stub.calls).toHaveLength(1);
      await advance(POLL_MS);
      expect(stub.calls).toHaveLength(2);
    });

    it("asks for one email per call", async () => {
      stub.returns(ONE_SENT, NOTHING);
      job.start();
      await advance(0);

      expect(stub.calls.length).toBeGreaterThanOrEqual(2);
      expect(stub.calls.every((call) => call.max === 1)).toBe(true);
    });

    it("ends the batch early when nothing is due and sleeps the poll interval", async () => {
      // batchSize is 3, but the second call finds nothing.
      stub.returns(ONE_SENT, NOTHING);
      job.start();
      await advance(0);
      expect(stub.calls).toHaveLength(2);

      await advance(POLL_MS - 1);
      expect(stub.calls).toHaveLength(2);
      await advance(1);
      expect(stub.calls).toHaveLength(3);
    });

    it("sleeps the poll interval after an empty batch", async () => {
      job.start();
      await advance(0);
      expect(stub.calls).toHaveLength(1);

      await advance(POLL_MS - 1);
      expect(stub.calls).toHaveLength(1);
      await advance(1);
      expect(stub.calls).toHaveLength(2);
    });

    it("starts the next batch without sleeping after a full batch", async () => {
      stub.returns(ONE_SENT, ONE_RETRIED, ONE_SENT);
      job.start();
      await advance(0);

      // Three emails fill the batch; the fourth call is the next batch's first, at once.
      expect(stub.calls).toHaveLength(4);
    });

    it("counts a retried or failed email as handled", async () => {
      stub.returns(
        { sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 },
        { sent: 0, retried: 1, failed: 0, linkOffOrigin: 0 },
        { sent: 0, retried: 0, failed: 1, linkOffOrigin: 0 },
      );
      job.start();
      await advance(0);

      expect(stub.calls).toHaveLength(4);
    });
  });

  describe("logging", () => {
    it("logs no line for an empty batch", async () => {
      job.start();
      await advance(0);

      expect(destination.entries()).toHaveLength(0);
    });

    it("logs one info line per batch with the counts", async () => {
      stub.returns(ONE_SENT, ONE_RETRIED, NOTHING);
      job.start();
      await advance(0);

      const infos = destination.entries().filter((entry) => entry["level"] === INFO);
      expect(infos).toHaveLength(1);
      expect(infos[0]).toMatchObject({ sent: 1, retried: 1, failed: 0 });
      expect(typeof infos[0]?.["failed"]).toBe("number");
    });

    // Review fix: a link off DASHBOARD_ORIGIN means the worker's config differs from the API's.
    it("logs an error line when links were off the dashboard origin", async () => {
      stub.returns({ sent: 0, retried: 1, failed: 0, linkOffOrigin: 1 }, NOTHING);
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ error_code: "link_off_origin", count: 1 });
    });

    it("logs no error line when every link was on the dashboard origin", async () => {
      stub.returns(ONE_SENT, ONE_RETRIED, NOTHING);
      job.start();
      await advance(0);

      const errors = destination.entries().filter((entry) => entry["level"] === ERROR);
      expect(errors).toHaveLength(0);
    });

    it("logs a separate line for each batch that handled something", async () => {
      stub.returns(ONE_SENT, NOTHING);
      stub.returns(ONE_SENT, NOTHING);
      job.start();
      await advance(0);
      await advance(POLL_MS);

      const infos = destination.entries().filter((entry) => entry["level"] === INFO);
      expect(infos).toHaveLength(2);
    });
  });
});
