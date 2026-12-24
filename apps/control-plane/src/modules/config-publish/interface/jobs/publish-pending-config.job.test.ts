import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapturedLogDestination } from "../../../../../test/fakes/shared/services/captured-log-destination.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type {
  PublishPendingConfigInput,
  PublishPendingConfigResult,
} from "../../application/ports/use-cases/publish-pending-config.use-case.port.ts";
import {
  PublicationErrors,
  type PublicationError,
} from "../../domain/enums/publication-error.enum.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { PublishPendingConfigJob } from "./publish-pending-config.job.ts";

const INFO = 30;
const WARN = 40;
const ERROR = 50;
const POLL_MS = 500;
const MAX_BACKOFF_MS = 30_000;

const A = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const B = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000bb");
const VERSION = ConfigVersion.create(5n);
const NOTHING: PublishPendingConfigResult = { outcome: "nothing_due" };

function published(
  workspaceId: WorkspaceId,
  overrides: { unavailableUpstreamIds?: string[]; previousBundleKept?: boolean } = {},
): PublishPendingConfigResult {
  return {
    outcome: "published",
    workspaceId,
    version: VERSION,
    unavailableUpstreamIds: [],
    previousBundleKept: false,
    ...overrides,
  };
}

function failed(
  workspaceId: WorkspaceId,
  reason: PublicationError = PublicationErrors.BUILD_FAILED,
): PublishPendingConfigResult {
  const error = new DomainError(ErrorCodes.INTERNAL, "Broken for made-up-private-text");
  return { outcome: "failed", workspaceId, reason, error };
}

class ScriptedPublish {
  readonly skips: string[][] = [];
  answer: (skip: string[]) => PublishPendingConfigResult | Promise<PublishPendingConfigResult> =
    () => NOTHING;

  async execute(input: PublishPendingConfigInput): Promise<PublishPendingConfigResult> {
    const skip = input.skip.map((workspaceId) => workspaceId.value);
    this.skips.push(skip);
    return this.answer(skip);
  }

  answersInOrder(...results: PublishPendingConfigResult[]): void {
    this.answer = () => results.shift() ?? NOTHING;
  }
}

describe("PublishPendingConfigJob", () => {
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
    destination = new CapturedLogDestination();
    job = new PublishPendingConfigJob({
      publishPendingConfig: publish,
      logger: createLogger({ service: "config-publisher-test", level: "info", destination }),
      settings: { pollIntervalMs: POLL_MS, maxBackoffMs: MAX_BACKOFF_MS },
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

  it("retries a failing workspace after 500 ms, doubling up to 30 s", async () => {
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

    await advance(130_000);

    const waits = attempts.slice(1).map((time, index) => time - (attempts[index] ?? 0));
    expect(waits.slice(0, 8)).toEqual([500, 1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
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

  it("stops trying any workspace for a while when the store is unavailable", async () => {
    publish.answer = () => failed(A, PublicationErrors.REDIS_UNAVAILABLE);
    job.start();
    await advance(0);
    expect(publish.skips).toEqual([[]]);

    await advance(POLL_MS);
    expect(publish.skips).toEqual([[], []]);
    await advance(2 * POLL_MS - 1);
    expect(publish.skips).toHaveLength(2);
    await advance(1);
    expect(publish.skips).toHaveLength(3);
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
        }),
      ]);
      expect(destination.lines().join()).not.toContain("made-up-private-text");
    });

    it("logs each published version, and an error for upstreams left without a credential", async () => {
      publish.answersInOrder(published(A, { unavailableUpstreamIds: ["upstream-1"] }));
      job.start();
      await advance(0);

      expect(logged(INFO)).toEqual([
        expect.objectContaining({ workspace_id: A.value, config_version: "5" }),
      ]);
      expect(logged(ERROR)).toEqual([
        expect.objectContaining({ workspace_id: A.value, upstream_ids: ["upstream-1"] }),
      ]);
    });

    it("warns when the replaced bundle stays in the store", async () => {
      publish.answersInOrder(published(A, { previousBundleKept: true }));
      job.start();
      await advance(0);

      expect(logged(WARN)).toEqual([expect.objectContaining({ workspace_id: A.value })]);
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
