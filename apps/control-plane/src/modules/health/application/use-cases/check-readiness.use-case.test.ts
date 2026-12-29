import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeDependencyProbe } from "../../../../../test/fakes/health/services/fake-dependency-probe.ts";
import type { IReadinessResult } from "../ports/use-cases/check-readiness.use-case.port.ts";
import { CheckReadinessUseCase } from "./check-readiness.use-case.ts";

const TIMEOUT_MS = 1000;

function track(promise: Promise<IReadinessResult>): {
  settled: boolean;
  result: Promise<IReadinessResult>;
} {
  const state = { settled: false, result: promise };
  void promise.then(() => {
    state.settled = true;
  });
  return state;
}

describe("CheckReadiness", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports not ready when one probe fails and the other is ok", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [
        new FakeDependencyProbe("postgres", "failing"),
        new FakeDependencyProbe("redis", "ok"),
      ],
      timeoutMs: TIMEOUT_MS,
    });

    expect(await useCase.execute()).toEqual({
      ready: false,
      checks: { postgres: "failed", redis: "ok" },
    });
  });

  it("counts a probe that throws synchronously as failed and still resolves", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [
        new FakeDependencyProbe("postgres", "throwing"),
        new FakeDependencyProbe("redis", "ok"),
      ],
      timeoutMs: TIMEOUT_MS,
    });

    expect(await useCase.execute()).toEqual({
      ready: false,
      checks: { postgres: "failed", redis: "ok" },
    });
  });

  it("counts a hanging probe as failed only after the timeout", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [new FakeDependencyProbe("postgres", "hanging")],
      timeoutMs: TIMEOUT_MS,
    });

    const run = track(useCase.execute());
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(run.settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(run.settled).toBe(true);
    expect(await run.result).toEqual({ ready: false, checks: { postgres: "failed" } });
  });

  it("never puts the failing probe's error text in the result", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [
        new FakeDependencyProbe("postgres", "failing"),
        new FakeDependencyProbe("redis", "throwing"),
      ],
      timeoutMs: TIMEOUT_MS,
    });

    const serialized = JSON.stringify(await useCase.execute());

    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("10.0.0.5");
  });

  it("runs probes in parallel so two hanging probes fail after one timeout, not two", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [
        new FakeDependencyProbe("postgres", "hanging"),
        new FakeDependencyProbe("redis", "hanging"),
      ],
      timeoutMs: TIMEOUT_MS,
    });

    const run = track(useCase.execute());
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

    expect(run.settled).toBe(true);
    expect(await run.result).toEqual({
      ready: false,
      checks: { postgres: "failed", redis: "failed" },
    });
  });

  it("calls every probe exactly once per execute", async () => {
    const probes = [
      new FakeDependencyProbe("postgres", "ok"),
      new FakeDependencyProbe("redis", "failing"),
      new FakeDependencyProbe("kafka", "throwing"),
    ];
    const useCase = new CheckReadinessUseCase({ probes, timeoutMs: TIMEOUT_MS });

    await useCase.execute();

    expect(probes.map((probe) => probe.calls)).toEqual([1, 1, 1]);
  });

  it("is ready and lists every probe as ok when all probes are ok", async () => {
    const useCase = new CheckReadinessUseCase({
      probes: [new FakeDependencyProbe("postgres", "ok"), new FakeDependencyProbe("redis", "ok")],
      timeoutMs: TIMEOUT_MS,
    });

    expect(await useCase.execute()).toEqual({
      ready: true,
      checks: { postgres: "ok", redis: "ok" },
    });
  });

  it("is ready with no checks when there are no probes", async () => {
    const useCase = new CheckReadinessUseCase({ probes: [], timeoutMs: TIMEOUT_MS });

    expect(await useCase.execute()).toEqual({ ready: true, checks: {} });
  });

  it("keeps a late-released hanging probe failed for that run and reports ok on the next run", async () => {
    const probe = new FakeDependencyProbe("postgres", "hanging");
    const useCase = new CheckReadinessUseCase({ probes: [probe], timeoutMs: TIMEOUT_MS });

    const first = useCase.execute();
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    probe.release();
    expect(await first).toEqual({ ready: false, checks: { postgres: "failed" } });

    const second = useCase.execute();
    probe.release();
    expect(await second).toEqual({ ready: true, checks: { postgres: "ok" } });
  });

  it("refuses two probes with the same name", () => {
    expect(
      () =>
        new CheckReadinessUseCase({
          probes: [
            new FakeDependencyProbe("postgres", "ok"),
            new FakeDependencyProbe("postgres", "ok"),
          ],
          timeoutMs: TIMEOUT_MS,
        }),
    ).toThrow();
  });

  it("refuses a probe with an empty name", () => {
    expect(
      () =>
        new CheckReadinessUseCase({
          probes: [new FakeDependencyProbe("", "ok")],
          timeoutMs: TIMEOUT_MS,
        }),
    ).toThrow();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses timeoutMs %s",
    (timeoutMs) => {
      expect(() => new CheckReadinessUseCase({ probes: [], timeoutMs })).toThrow();
    },
  );
});
