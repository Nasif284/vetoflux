import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aWorkspaceConfig, WORKSPACE_ID } from "../../../test/builders/workspace-config.builder.ts";
import { InMemoryConfigRepository } from "../../../test/fakes/repositories/in-memory-config.repository.ts";
import { InMemoryLoadedConfigRepository } from "../../../test/fakes/repositories/in-memory-loaded-config.repository.ts";
import { FixedClock } from "../../../test/fakes/services/fixed-clock.ts";
import { FakeRefreshWorkspaceConfig } from "../../../test/fakes/use-cases/fake-refresh-workspace-config.ts";
import type { IRefreshWorkspaceConfig } from "../../application/ports/use-cases/refresh-workspace-config.use-case.port.ts";
import { RefreshWorkspaceConfigUseCase } from "../../application/use-cases/refresh-workspace-config.use-case.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { CheckConfigVersionsJob } from "./check-config-versions.job.ts";

const WORKSPACE_A = WorkspaceId.create(WORKSPACE_ID);
const WORKSPACE_B = WorkspaceId.create("11111111-1111-4111-8111-222222222222");
const INTERVAL_MS = 5_000;
const ERROR = 50;

function inputFor(workspaceId: WorkspaceId) {
  return { workspaceId, minVersion: null, onlyIfLoaded: true };
}

describe("CheckConfigVersionsJob", () => {
  let refresh: FakeRefreshWorkspaceConfig;
  let lines: string[];
  let workspaces: WorkspaceId[];
  let listFailure: Error | null;
  let job: CheckConfigVersionsJob;

  beforeEach(() => {
    vi.useFakeTimers();
    refresh = new FakeRefreshWorkspaceConfig();
    lines = [];
    workspaces = [WORKSPACE_A];
    listFailure = null;
    job = aJob(refresh);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function aJob(useCase: IRefreshWorkspaceConfig): CheckConfigVersionsJob {
    const logger = createLogger({
      service: "edge-gateway",
      level: "debug",
      destination: { write: (line) => lines.push(line) },
    });
    const loadedWorkspaces = (): readonly WorkspaceId[] => {
      if (listFailure !== null) {
        throw listFailure;
      }
      return workspaces;
    };
    return new CheckConfigVersionsJob({ loadedWorkspaces, refresh: useCase, logger });
  }

  function errors(): Record<string, unknown>[] {
    return lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => Number(entry["level"]) >= ERROR);
  }

  describe("when something fails", () => {
    it("logs the workspace that fails and still checks the others", async () => {
      workspaces = [WORKSPACE_A, WORKSPACE_B];
      refresh.fail(EdgeGatewayErrors.gatewayUnavailable(new Error("redis down")), WORKSPACE_A);
      job.start();

      await vi.advanceTimersByTimeAsync(INTERVAL_MS);

      expect(refresh.inputs).toStrictEqual([inputFor(WORKSPACE_A), inputFor(WORKSPACE_B)]);
      expect(errors()).toHaveLength(1);
      expect(errors()[0]).toMatchObject({ workspace_id: WORKSPACE_A.value, reason: "redis down" });

      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(refresh.inputs).toHaveLength(4);
    });

    it("logs a failure to list the workspaces and goes on", async () => {
      listFailure = new TypeError("password=hunter2");
      job.start();

      await vi.advanceTimersByTimeAsync(INTERVAL_MS);

      expect(errors()).toHaveLength(1);
      expect(lines.join("")).not.toContain("hunter2");
      expect(refresh.inputs).toStrictEqual([]);

      listFailure = null;
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(refresh.inputs).toStrictEqual([inputFor(WORKSPACE_A)]);
    });

    it("does not start a second round while one is running", async () => {
      const release = refresh.hold();
      job.start();

      await vi.advanceTimersByTimeAsync(INTERVAL_MS * 4);
      expect(refresh.inputs).toHaveLength(1);

      release();
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(refresh.inputs).toHaveLength(2);
    });
  });

  describe("the schedule", () => {
    it("checks every loaded workspace every 5 seconds, not before", async () => {
      workspaces = [WORKSPACE_A, WORKSPACE_B];
      job.start();

      await vi.advanceTimersByTimeAsync(INTERVAL_MS - 1);
      expect(refresh.inputs).toStrictEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(refresh.inputs).toStrictEqual([inputFor(WORKSPACE_A), inputFor(WORKSPACE_B)]);

      workspaces = [WORKSPACE_B];
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(refresh.inputs.slice(2)).toStrictEqual([inputFor(WORKSPACE_B)]);
    });

    it("starts one timer when started twice", async () => {
      job.start();
      job.start();

      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);
      expect(refresh.inputs).toHaveLength(1);

      job.stop();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("ends on stop and leaves no timer", async () => {
      job.start();

      job.stop();

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);
      expect(refresh.inputs).toStrictEqual([]);
    });

    it("leaves no timer when stopped during a running round", async () => {
      const release = refresh.hold();
      job.start();
      await vi.advanceTimersByTimeAsync(INTERVAL_MS);

      job.stop();
      release();
      await vi.advanceTimersByTimeAsync(0);

      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3);
      expect(refresh.inputs).toHaveLength(1);
    });

    it("does not keep the process alive", () => {
      vi.useRealTimers();
      const intervals = vi.spyOn(globalThis, "setInterval");
      const timeouts = vi.spyOn(globalThis, "setTimeout");

      job.start();
      const handles = [...intervals.mock.results, ...timeouts.mock.results].map(
        (result) => result.value as NodeJS.Timeout,
      );
      const keeping = handles.map((handle) => handle.hasRef());
      job.stop();

      expect(keeping.length).toBeGreaterThan(0);
      expect(keeping).not.toContain(true);
    });
  });

  it("picks up a new version within 5 seconds when the message is lost", async () => {
    const configs = new InMemoryConfigRepository();
    const loaded = new InMemoryLoadedConfigRepository();
    const clock = new FixedClock(new Date("2026-12-30T12:00:00.000Z"));
    const useCase = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
    const publish = (version: bigint): void => {
      const config = aWorkspaceConfig({ version: ConfigVersion.create(version) });
      const bundleHash = version.toString(16).padStart(64, "0");
      configs.setCurrent(WORKSPACE_A, { version: config.version, bundleHash });
      configs.setBundle(WORKSPACE_A, config.version, config);
    };
    publish(7n);
    await useCase.execute({ workspaceId: WORKSPACE_A, minVersion: null, onlyIfLoaded: false });
    job = aJob(useCase);
    job.start();

    publish(8n);
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);

    expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(8n);
    job.stop();
  });
});
