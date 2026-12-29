import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IApplyPendingRevocationsResult } from "../../application/ports/use-cases/apply-pending-revocations.use-case.port.ts";
import type {
  IPublishPendingConfigInput,
  PublishPendingConfigResult,
} from "../../application/ports/use-cases/publish-pending-config.use-case.port.ts";
import {
  PublicationErrors,
  type PublicationError,
} from "../../domain/enums/publication-error.enum.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { PublishPendingConfigJob } from "./publish-pending-config.job.ts";

const INFO = 30;
const ERROR = 50;
const POLL_MS = 500;
const MAX_BACKOFF_MS = 30_000;
const MAX_WORKSPACE_BACKOFF_MS = 300_000;

const A = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const B = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000bb");
const VERSION = ConfigVersion.create(5n);
const NOTHING: PublishPendingConfigResult = { outcome: "nothing_due" };

function published(
  workspaceId: WorkspaceId,
  overrides: { unavailableUpstreamIds?: string[] } = {},
): PublishPendingConfigResult {
  return {
    outcome: "published",
    workspaceId,
    version: VERSION,
    unavailableUpstreamIds: [],
    waitedMs: 1_200,
    ...overrides,
  };
}

function failed(
  workspaceId: WorkspaceId,
  reason: PublicationError = PublicationErrors.BUILD_FAILED,
  storeReachable = true,
): PublishPendingConfigResult {
  const error = new DomainError(ErrorCodes.INTERNAL, "Broken for made-up-private-text");
  return { outcome: "failed", workspaceId, reason, error, waitedMs: 1_200, storeReachable };
}

class ScriptedPublish {
  readonly skips: string[][] = [];
  answer: (skip: string[]) => PublishPendingConfigResult | Promise<PublishPendingConfigResult> =
    () => NOTHING;

  async execute(input: IPublishPendingConfigInput): Promise<PublishPendingConfigResult> {
    const skip = input.skip.map((workspaceId) => workspaceId.value);
    this.skips.push(skip);
    return this.answer(skip);
  }

  answersInOrder(...results: PublishPendingConfigResult[]): void {
    this.answer = () => results.shift() ?? NOTHING;
  }
}

class ScriptedRevocations {
  runs = 0;
  answer: () => Promise<IApplyPendingRevocationsResult> = () =>
    Promise.resolve({ pending: 0, oldestPendingMs: null, failed: 0 });

  execute(): Promise<IApplyPendingRevocationsResult> {
    this.runs += 1;
    return this.answer();
  }
}

describe("PublishPendingConfigJob", () => {
  let revocations: ScriptedRevocations;
  let publish: ScriptedPublish;
  let destination: CapturedLogDestination;
  let job: PublishPendingConfigJob;

  const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const logged = (level: number): Record<string, unknown>[] =>
    destination.entries().filter((entry) => entry["level"] === level);

  beforeEach(() => {
    vi.useFakeTimers();
    publish = new ScriptedPublish();
    revocations = new ScriptedRevocations();
    destination = new CapturedLogDestination();
    job = new PublishPendingConfigJob({
      applyPendingRevocations: revocations,
      publishPendingConfig: publish,
      logger: createLogger({ service: "config-publisher-test", level: "info", destination }),
      settings: {
        pollIntervalMs: POLL_MS,
        maxBackoffMs: MAX_BACKOFF_MS,
        maxWorkspaceBackoffMs: MAX_WORKSPACE_BACKOFF_MS,
      },
    });
  });

  afterEach(async () => {
    await job.stop();
    vi.useRealTimers();
  });

  it("throws when started twice", () => {
    job.start();

    expect(() => {
      job.start();
    }).toThrow("already started");
  });

  it("waits for the publish in flight before stop() resolves, and starts no other", async () => {
    let finish: (result: PublishPendingConfigResult) => void = () => undefined;
    publish.answer = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    job.start();
    await advance(0);
    let stopped = false;
    const stopping = job.stop().then(() => {
      stopped = true;
    });
    await advance(POLL_MS);
    expect(stopped).toBe(false);

    finish(published(A));
    await stopping;

    expect(publish.skips).toHaveLength(1);
  });

  it("publishes everything that is due without waiting, then polls", async () => {
    publish.answersInOrder(published(A), published(B));
    job.start();
    await advance(0);
    expect(publish.skips).toHaveLength(3);

    await advance(POLL_MS - 1);
    expect(publish.skips).toHaveLength(3);
    await advance(1);
    expect(publish.skips).toHaveLength(4);
  });

  it("keeps publishing other workspaces while one keeps failing", async () => {
    let publishedB = 0;
    publish.answer = (skip) => {
      if (!skip.includes(A.value)) {
        return failed(A);
      }
      publishedB += 1;
      return publishedB % 2 === 1 ? published(B) : NOTHING;
    };
    job.start();

    await advance(10_000);

    expect(publishedB).toBeGreaterThan(20);
    expect(logged(ERROR).length).toBeLessThan(10);
  });

  it("retries a failing workspace after 500 ms, doubling up to 5 min", async () => {
    const attempts: number[] = [];
    const started = performance.now();
    publish.answer = (skip) => {
      if (skip.includes(A.value)) {
        return NOTHING;
      }
      attempts.push(performance.now() - started);
      return failed(A);
    };
    job.start();

    await advance(1_200_000);

    const waits = attempts.slice(1).map((time, index) => time - (attempts[index] ?? 0));
    expect(waits.slice(0, 12)).toEqual([
      500, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 64_000, 128_000, 256_000, 300_000, 300_000,
    ]);
  });

  it("starts over at 500 ms once the workspace was published", async () => {
    publish.answersInOrder(
      failed(A),
      NOTHING,
      failed(A),
      NOTHING,
      NOTHING,
      published(A),
      failed(A),
    );
    job.start();

    await advance(1_500);
    expect(publish.skips.at(-1)).toEqual([A.value]);
    await advance(500);

    expect(publish.skips.at(-1)).toEqual([]);
  });

  it("pauses the whole loop, longer each time, while the store is unreachable", async () => {
    publish.answer = () => failed(A, PublicationErrors.REDIS_UNAVAILABLE, false);
    job.start();
    await advance(0);
    expect(publish.skips).toHaveLength(1);

    await advance(POLL_MS);
    expect(publish.skips).toHaveLength(2);
    await advance(2 * POLL_MS - 1);
    expect(publish.skips).toHaveLength(2);
    await advance(1);
    expect(publish.skips).toHaveLength(3);
  });

  it("lets other workspaces go first after an outage, without counting it as a failure", async () => {
    const attempts: number[] = [];
    const started = performance.now();
    publish.answer = (skip) => {
      if (skip.includes(A.value)) {
        return NOTHING;
      }
      attempts.push(performance.now() - started);
      return failed(A, PublicationErrors.REDIS_UNAVAILABLE, attempts.length > 1);
    };
    job.start();

    await advance(3_000);

    expect(publish.skips[1]).toEqual([A.value]);
    expect(attempts.slice(0, 3)).toEqual([0, 1_000, 1_500]);
  });

  it("one workspace that Redis refuses never pauses the others", async () => {
    let publishedB = 0;
    publish.answer = (skip) => {
      if (!skip.includes(A.value)) {
        return failed(A, PublicationErrors.REDIS_UNAVAILABLE);
      }
      publishedB += 1;
      return publishedB % 2 === 1 ? published(B) : NOTHING;
    };
    job.start();

    await advance(10_000);

    expect(publishedB).toBeGreaterThan(20);
  });

  it("applies every pending revocation before each publish", async () => {
    const order: string[] = [];
    revocations.answer = () => {
      order.push("revocations");
      return Promise.resolve({ pending: 1, oldestPendingMs: 10, failed: 0 });
    };
    publish.answer = () => {
      order.push("publish");
      return order.length < 4 ? published(A) : NOTHING;
    };
    job.start();
    await advance(0);

    expect(order).toEqual(["revocations", "publish", "revocations", "publish"]);
  });

  it("backs off without publishing when the revocations cannot be applied at all", async () => {
    revocations.answer = () => Promise.reject(new Error("made-up-private-text"));
    job.start();
    await advance(POLL_MS);

    expect(revocations.runs).toBe(2);
    expect(publish.skips).toEqual([]);
    expect(logged(ERROR)[0]).toMatchObject({ error_code: "Error" });
  });

  it("backs off and keeps running when nothing could be claimed", async () => {
    publish.answer = () => Promise.reject(new Error("connect failed for made-up-private-text"));
    job.start();
    await advance(POLL_MS);

    expect(publish.skips).toHaveLength(2);
    expect(logged(ERROR)).toHaveLength(2);
    expect(logged(ERROR)[0]).toMatchObject({ error_code: "Error" });
  });

  describe("logging", () => {
    it("logs a failure by workspace, reason and code, never by its message", async () => {
      publish.answersInOrder(failed(A));
      job.start();
      await advance(0);

      expect(logged(ERROR)).toEqual([
        expect.objectContaining({
          workspace_id: A.value,
          reason: PublicationErrors.BUILD_FAILED,
          error_code: ErrorCodes.INTERNAL,
          waited_ms: 1_200,
        }),
      ]);
      expect(destination.lines().join()).not.toContain("made-up-private-text");
    });

    it("logs each published version, and an error for upstreams left without a credential", async () => {
      publish.answersInOrder(published(A, { unavailableUpstreamIds: ["upstream-1"] }));
      job.start();
      await advance(0);

      expect(logged(INFO)).toEqual([
        expect.objectContaining({ workspace_id: A.value, config_version: "5", waited_ms: 1_200 }),
      ]);
      expect(logged(ERROR)).toEqual([
        expect.objectContaining({ workspace_id: A.value, upstream_ids: ["upstream-1"] }),
      ]);
    });

    it("logs an error every 30 s while a change waits longer than 10 s", async () => {
      revocations.answer = () =>
        Promise.resolve({ pending: 3, oldestPendingMs: 10_001, failed: 0 });
      job.start();
      await advance(29_999);
      expect(logged(ERROR)).toEqual([
        expect.objectContaining({ pending: 3, oldest_pending_age_ms: 10_001 }),
      ]);

      await advance(1);

      expect(logged(ERROR)).toHaveLength(2);
    });

    it("logs no error for a change that waits 10 s or less", async () => {
      revocations.answer = () =>
        Promise.resolve({ pending: 1, oldestPendingMs: 10_000, failed: 0 });
      job.start();
      await advance(POLL_MS);

      expect(destination.entries()).toEqual([]);
    });

    it("logs an error when some revocations could not be applied", async () => {
      revocations.answer = () => Promise.resolve({ pending: 2, oldestPendingMs: 10, failed: 1 });
      job.start();
      await advance(0);

      expect(logged(ERROR)).toEqual([expect.objectContaining({ failed: 1 })]);
    });

    it("logs an error when the store is ahead of the database", async () => {
      publish.answersInOrder({ outcome: "store_ahead", workspaceId: A, version: VERSION });
      job.start();
      await advance(0);

      expect(logged(ERROR)).toEqual([
        expect.objectContaining({
          workspace_id: A.value,
          config_version: "5",
          reason: PublicationErrors.REDIS_AHEAD,
        }),
      ]);
    });

    it("logs nothing while idle", async () => {
      job.start();
      await advance(10 * POLL_MS);

      expect(destination.entries()).toEqual([]);
    });
  });
});
