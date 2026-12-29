import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import type { IReconcilePublishedConfigResult } from "../../application/ports/use-cases/reconcile-published-config.use-case.port.ts";
import { ReconcilePublishedConfigJob } from "./reconcile-published-config.job.ts";

const INFO = 30;
const ERROR = 50;
const INTERVAL_MS = 60_000;

describe("ReconcilePublishedConfigJob", () => {
  let calls: number;
  let answer: () => Promise<IReconcilePublishedConfigResult>;
  let destination: CapturedLogDestination;
  let job: ReconcilePublishedConfigJob;

  const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const answerWith = (result: IReconcilePublishedConfigResult): void => {
    answer = () => Promise.resolve(result);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    calls = 0;
    answerWith({ checked: 3, requested: 0, failed: 0 });
    destination = new CapturedLogDestination();
    job = new ReconcilePublishedConfigJob({
      reconcilePublishedConfig: {
        execute: () => {
          calls += 1;
          return answer();
        },
      },
      logger: createLogger({ service: "config-publisher-test", level: "info", destination }),
      settings: { intervalMs: INTERVAL_MS },
    });
  });

  afterEach(async () => {
    await job.stop();
    vi.useRealTimers();
  });

  it("runs at startup and then once per interval", async () => {
    job.start();
    await advance(0);
    expect(calls).toBe(1);

    await advance(INTERVAL_MS - 1);
    expect(calls).toBe(1);
    await advance(1);
    expect(calls).toBe(2);
  });

  it("throws when started twice", () => {
    job.start();

    expect(() => {
      job.start();
    }).toThrow("already started");
  });

  it("stops at once while it sleeps", async () => {
    job.start();
    await advance(0);

    await job.stop();
    await advance(INTERVAL_MS * 2);

    expect(calls).toBe(1);
  });

  it("logs a failed run by its code only and tries again after the interval", async () => {
    answer = () => Promise.reject(new Error("made-up-private-text"));
    job.start();
    await advance(INTERVAL_MS);

    expect(calls).toBe(2);
    expect(destination.entries()[0]).toMatchObject({ level: ERROR, error_code: "Error" });
    expect(destination.lines().join()).not.toContain("made-up-private-text");
  });

  it("logs nothing when nothing was lost", async () => {
    job.start();
    await advance(0);

    expect(destination.entries()).toEqual([]);
  });

  it("logs how many workspaces it asked to publish again", async () => {
    answerWith({ checked: 3, requested: 2, failed: 0 });
    job.start();
    await advance(0);

    expect(destination.entries()).toMatchObject([{ level: INFO, checked: 3, requested: 2 }]);
  });

  it("logs an error when some workspaces could not be checked", async () => {
    answerWith({ checked: 3, requested: 0, failed: 1 });
    job.start();
    await advance(0);

    expect(destination.entries()).toMatchObject([{ level: ERROR, checked: 3, failed: 1 }]);
  });
});
