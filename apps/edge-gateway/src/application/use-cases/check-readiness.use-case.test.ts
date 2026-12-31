import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeReadinessProbe } from "../../../test/fakes/services/fake-readiness-probe.ts";
import { CheckStatuses } from "../../domain/enums/check-status.enum.ts";
import { CheckReadinessUseCase } from "./check-readiness.use-case.ts";

const TIMEOUT_MS = 500;
const { OK, FAILED } = CheckStatuses;

const ALL_OK = { ready: true, checks: { redis: OK, subscription: OK } };
const REDIS_DOWN = { ready: false, checks: { redis: FAILED, subscription: OK } };
const SUBSCRIPTION_DOWN = { ready: false, checks: { redis: OK, subscription: FAILED } };
const BOTH_DOWN = { ready: false, checks: { redis: FAILED, subscription: FAILED } };

describe("CheckReadinessUseCase", () => {
  let probe: FakeReadinessProbe;
  let useCase: CheckReadinessUseCase;

  beforeEach(() => {
    vi.useFakeTimers();
    probe = new FakeReadinessProbe();
    useCase = new CheckReadinessUseCase({ probe, timeoutMs: TIMEOUT_MS });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["failing", "throwing"] as const)("is not ready when Redis is %s", async (mode) => {
    probe.redis = mode;

    await expect(useCase.execute()).resolves.toEqual(REDIS_DOWN);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails a hanging Redis check exactly at the timeout", async () => {
    probe.redis = "hanging";
    let settled = false;
    const running = useCase.execute();
    const settle = (): void => {
      settled = true;
    };
    void running.then(settle, settle);

    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await expect(running).resolves.toEqual(REDIS_DOWN);
  });

  it("is not ready when the subscription is down", async () => {
    probe.subscribed = false;

    await expect(useCase.execute()).resolves.toEqual(SUBSCRIPTION_DOWN);
  });

  it("is not ready when asking about the subscription throws", async () => {
    probe.subscriptionThrows = true;

    await expect(useCase.execute()).resolves.toEqual(SUBSCRIPTION_DOWN);
  });

  it("reports both checks when both are down", async () => {
    probe.redis = "failing";
    probe.subscribed = false;

    await expect(useCase.execute()).resolves.toEqual(BOTH_DOWN);
  });

  it.each(["failing", "throwing"] as const)(
    "keeps the error text of a %s Redis and subscription out of the result",
    async (mode) => {
      probe.redis = mode;
      probe.subscriptionThrows = true;

      const printed = JSON.stringify(await useCase.execute());

      expect(printed).not.toMatch(/hunter2|password|10\.0\.0\.5|crashed|connect/);
    },
  );

  it("is ready when both checks pass and leaves no timer behind", async () => {
    await expect(useCase.execute()).resolves.toEqual(ALL_OK);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is ready again on the next run once Redis recovers", async () => {
    probe.redis = "failing";
    await expect(useCase.execute()).resolves.toEqual(REDIS_DOWN);

    probe.redis = "ok";
    await expect(useCase.execute()).resolves.toEqual(ALL_OK);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses a timeout of %s ms",
    (timeoutMs) => {
      expect(() => new CheckReadinessUseCase({ probe, timeoutMs })).toThrow();
    },
  );
});
