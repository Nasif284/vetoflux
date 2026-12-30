import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import { aWorkspaceConfig, WORKSPACE_ID } from "../../../test/builders/workspace-config.builder.ts";
import { InMemoryConfigRepository } from "../../../test/fakes/repositories/in-memory-config.repository.ts";
import { InMemoryLoadedConfigRepository } from "../../../test/fakes/repositories/in-memory-loaded-config.repository.ts";
import { FixedClock } from "../../../test/fakes/services/fixed-clock.ts";
import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import type { ILoadedConfig } from "../ports/repositories/loaded-config.repository.port.ts";
import { RefreshWorkspaceConfigUseCase } from "./refresh-workspace-config.use-case.ts";

const START = new Date("2026-12-30T12:00:00.000Z");
const WORKSPACE_A = WorkspaceId.create(WORKSPACE_ID);
const WORKSPACE_B = WorkspaceId.create("11111111-1111-4111-8111-222222222222");
const UNAVAILABLE = { code: ErrorCodes.GATEWAY_UNAVAILABLE };

function v(version: bigint): ConfigVersion {
  return ConfigVersion.create(version);
}

function hashOf(version: bigint): string {
  return version.toString(16).padStart(64, "0");
}

function configAt(version: bigint, workspaceId = WORKSPACE_A): WorkspaceConfig {
  return aWorkspaceConfig({ workspaceId, version: v(version) });
}

function redisDown() {
  return EdgeGatewayErrors.gatewayUnavailable(new Error("redis down"));
}

describe("RefreshWorkspaceConfigUseCase", () => {
  let configs: InMemoryConfigRepository;
  let loaded: InMemoryLoadedConfigRepository;
  let clock: FixedClock;
  let useCase: RefreshWorkspaceConfigUseCase;

  beforeEach(() => {
    configs = new InMemoryConfigRepository();
    loaded = new InMemoryLoadedConfigRepository();
    clock = new FixedClock(START);
    useCase = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
  });

  function publish(version: bigint, workspaceId = WORKSPACE_A): void {
    configs.setCurrent(workspaceId, { version: v(version), bundleHash: hashOf(version) });
    configs.setBundle(workspaceId, v(version), configAt(version, workspaceId));
  }

  function holdLoaded(version: bigint, overrides: Partial<ILoadedConfig> = {}): ILoadedConfig {
    const entry: ILoadedConfig = {
      config: configAt(version),
      bundleHash: hashOf(version),
      confirmedAt: START,
      newerFailedSince: null,
      ...overrides,
    };
    loaded.save(entry);
    return entry;
  }

  function refresh(
    minVersion: bigint | null = null,
    options: { workspaceId?: WorkspaceId; onlyIfLoaded?: boolean } = {},
  ): Promise<void> {
    return useCase.execute({
      workspaceId: options.workspaceId ?? WORKSPACE_A,
      minVersion: minVersion === null ? null : v(minVersion),
      onlyIfLoaded: options.onlyIfLoaded ?? false,
    });
  }

  describe("what it refuses", () => {
    it.each([null, 7n])("fails and keeps what is loaded (%s) when Redis is down", async (held) => {
      const before = held === null ? null : holdLoaded(held);
      configs.fail("findCurrent", redisDown());
      clock.advance(3_000);

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toStrictEqual(before);
    });

    it.each([null, 7n])("fails and keeps what is loaded (%s) without a current", async (held) => {
      const before = held === null ? null : holdLoaded(held);
      clock.advance(3_000);

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toStrictEqual(before);
      expect(configs.findBundleCalls).toHaveLength(0);
    });

    it("never swaps to a lower version", async () => {
      const before = holdLoaded(7n);
      publish(6n);
      clock.advance(3_000);

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toStrictEqual(before);
      expect(configs.findBundleCalls).toHaveLength(0);
    });

    it("never loads a bundle whose SHA-256 does not match", async () => {
      publish(7n);
      configs.fail("findBundle", EdgeGatewayErrors.configInvalid("bundle hash does not match"));

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toBeNull();
    });

    it.each([
      ["workspace", configAt(7n, WORKSPACE_B)],
      ["version", configAt(6n)],
    ])("never loads a bundle that belongs to another %s", async (_label, wrong) => {
      publish(7n);
      configs.setBundle(WORKSPACE_A, v(7n), wrong);

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toBeNull();
      expect(loaded.stored(WORKSPACE_B)).toBeNull();
    });

    it("saves nothing when the bundle is missing twice and nothing was loaded", async () => {
      publish(7n);
      configs.removeBundle(WORKSPACE_A, v(7n));

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toBeNull();
      expect(configs.findCurrentCalls).toHaveLength(2);
      expect(configs.findBundleCalls).toHaveLength(2);
    });

    it("refuses a lower current found when reading again for a missing bundle", async () => {
      const before = holdLoaded(7n);
      publish(8n);
      configs.removeBundle(WORKSPACE_A, v(8n));
      const held = configs.hold("findBundle");

      const running = refresh();
      await held.reached;
      publish(6n);
      held.release();

      await expect(running).rejects.toMatchObject(UNAVAILABLE);
      expect(loaded.stored(WORKSPACE_A)).toStrictEqual({ ...before, newerFailedSince: START });
      expect(configs.findBundleCalls.map((call) => call.version)).toStrictEqual([8n]);
    });
  });

  describe("when a newer bundle cannot be loaded", () => {
    const failures: [string, () => void][] = [
      [
        "its hash does not match",
        () => {
          configs.fail("findBundle", EdgeGatewayErrors.configInvalid("hash does not match"));
        },
      ],
      [
        "it is missing twice",
        () => {
          configs.removeBundle(WORKSPACE_A, v(8n));
        },
      ],
      [
        "it belongs to another workspace",
        () => {
          configs.setBundle(WORKSPACE_A, v(8n), configAt(8n, WORKSPACE_B));
        },
      ],
      [
        "it belongs to another version",
        () => {
          configs.setBundle(WORKSPACE_A, v(8n), configAt(9n));
        },
      ],
      [
        "the store fails on the bundle read",
        () => {
          configs.fail("findBundle", redisDown());
        },
      ],
    ];

    it.each(failures)(
      "keeps the old config and notes the time when %s",
      async (_label, breakIt) => {
        const before = holdLoaded(7n);
        publish(8n);
        breakIt();
        clock.advance(3_000);
        const readStart = clock.now();
        const held = configs.hold("findCurrent");

        const running = refresh();
        await held.reached;
        clock.advance(2_000);
        held.release();

        await expect(running).rejects.toMatchObject(UNAVAILABLE);
        expect(loaded.stored(WORKSPACE_A)).toStrictEqual({
          config: before.config,
          bundleHash: before.bundleHash,
          confirmedAt: readStart,
          newerFailedSince: readStart,
        });
      },
    );

    it("keeps the time of the first failure on repeated failures", async () => {
      holdLoaded(7n);
      publish(8n);
      configs.removeBundle(WORKSPACE_A, v(8n));
      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);
      clock.advance(5_000);

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toMatchObject({
        confirmedAt: clock.now(),
        newerFailedSince: START,
      });
    });

    it("does not swap when the same version with another hash cannot be loaded", async () => {
      const before = holdLoaded(7n);
      configs.setCurrent(WORKSPACE_A, { version: v(7n), bundleHash: hashOf(99n) });
      configs.fail("findBundle", EdgeGatewayErrors.configInvalid("hash does not match"));

      await expect(refresh()).rejects.toMatchObject(UNAVAILABLE);

      expect(loaded.stored(WORKSPACE_A)).toStrictEqual({ ...before, newerFailedSince: START });
    });
  });

  describe("what it loads", () => {
    it("does not call the store for a workspace that is not loaded when asked so", async () => {
      publish(7n);

      await refresh(null, { onlyIfLoaded: true });

      expect(configs.findCurrentCalls).toHaveLength(0);
      expect(loaded.stored(WORKSPACE_A)).toBeNull();
    });

    it("reloads a loaded workspace when only loaded ones are asked for", async () => {
      holdLoaded(7n);
      publish(8n);

      await refresh(null, { onlyIfLoaded: true });

      expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(8n);
    });

    it("saves a newer bundle, confirmed at the time the read started", async () => {
      holdLoaded(7n, { newerFailedSince: START });
      publish(8n);
      clock.advance(3_000);
      const readStart = clock.now();
      const held = configs.hold("findBundle");

      const running = refresh();
      await held.reached;
      clock.advance(2_000);
      held.release();
      await running;

      const entry = loaded.stored(WORKSPACE_A);
      expect(entry?.config.version.value).toBe(8n);
      expect(entry).toMatchObject({
        bundleHash: hashOf(8n),
        confirmedAt: readStart,
        newerFailedSince: null,
      });
    });

    it.each([null, START])(
      "only confirms the same version and hash, newerFailedSince staying %s",
      async (failedSince) => {
        const before = holdLoaded(7n, { newerFailedSince: failedSince });
        publish(7n);
        clock.advance(3_000);
        const readStart = clock.now();
        const held = configs.hold("findCurrent");

        const running = refresh();
        await held.reached;
        clock.advance(2_000);
        held.release();
        await running;

        expect(configs.findBundleCalls).toHaveLength(0);
        expect(loaded.stored(WORKSPACE_A)).toStrictEqual({ ...before, confirmedAt: readStart });
      },
    );

    it("reloads the same version when its hash is different", async () => {
      const before = holdLoaded(7n);
      publish(7n);
      configs.setCurrent(WORKSPACE_A, { version: v(7n), bundleHash: hashOf(99n) });

      await refresh();

      expect(configs.findBundleCalls).toHaveLength(1);
      expect(loaded.stored(WORKSPACE_A)?.config).not.toBe(before.config);
      expect(loaded.stored(WORKSPACE_A)?.bundleHash).toBe(hashOf(99n));
    });

    it("reads current again when its bundle is gone", async () => {
      publish(7n);
      configs.removeBundle(WORKSPACE_A, v(7n));
      const held = configs.hold("findBundle");

      const running = refresh();
      await held.reached;
      publish(8n);
      held.release();
      await running;

      expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(8n);
      expect(loaded.stored(WORKSPACE_A)?.bundleHash).toBe(hashOf(8n));
      expect(configs.findCurrentCalls).toHaveLength(2);
    });

    it("looks with peek and never counts as a use", async () => {
      publish(7n);

      await refresh();
      await refresh(null, { onlyIfLoaded: true });

      expect(loaded.peekCalls).toContain(WORKSPACE_A.value);
      expect(loaded.findCalls).toHaveLength(0);
    });
  });

  describe("one load at a time per workspace", () => {
    it("loads a bundle once for many requests at the same time", async () => {
      publish(7n);
      const held = configs.hold("findCurrent");

      const running = Array.from({ length: 20 }, () => refresh());
      await held.reached;
      held.release();
      await Promise.all(running);

      expect(configs.findCurrentCalls).toHaveLength(1);
      expect(configs.findBundleCalls).toHaveLength(1);
    });

    it("does not make one workspace wait for another", async () => {
      publish(7n);
      publish(3n, WORKSPACE_B);
      const held = configs.hold("findCurrent", WORKSPACE_A);

      const slow = refresh();
      await held.reached;
      await refresh(null, { workspaceId: WORKSPACE_B });

      expect(loaded.stored(WORKSPACE_B)?.config.version.value).toBe(3n);
      expect(loaded.stored(WORKSPACE_A)).toBeNull();
      held.release();
      await slow;
      expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(7n);
    });

    it("loads once more, for all of them, when callers needed a newer version", async () => {
      publish(7n);
      const held = configs.hold("findCurrent");

      const first = refresh();
      await held.reached;
      publish(8n);
      const later = [refresh(8n), refresh(8n), refresh(8n)];
      held.release();
      await Promise.all([first, ...later]);

      expect(configs.findCurrentCalls).toHaveLength(2);
      expect(configs.findBundleCalls).toHaveLength(2);
      expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(8n);
    });

    it("loads only once more when the newer version still is not there", async () => {
      publish(7n);
      const held = configs.hold("findCurrent");

      const first = refresh();
      await held.reached;
      const later = [refresh(8n), refresh(8n)];
      held.release();
      await Promise.allSettled([first, ...later]);

      expect(configs.findCurrentCalls).toHaveLength(2);
      expect(configs.findBundleCalls).toHaveLength(1);
    });

    it("does not load again when the running load reached the needed version", async () => {
      publish(7n);
      const held = configs.hold("findCurrent");

      const first = refresh();
      await held.reached;
      const second = refresh(7n);
      held.release();
      await Promise.all([first, second]);

      expect(configs.findCurrentCalls).toHaveLength(1);
    });

    it("does not load again for a needed version when the running load fails", async () => {
      publish(7n);
      configs.fail("findCurrent", redisDown());
      const held = configs.hold("findCurrent");

      const running = [refresh(), refresh(8n)];
      const outcomes = Promise.allSettled(running);
      await held.reached;
      held.release();

      expect((await outcomes).map(({ status }) => status)).toStrictEqual(["rejected", "rejected"]);
      expect(configs.findCurrentCalls).toHaveLength(1);
    });

    it("fails every caller of a failed load, and tries again on a later call", async () => {
      publish(7n);
      configs.fail("findCurrent", redisDown());
      const held = configs.hold("findCurrent");
      const running = [refresh(), refresh()];
      const outcomes = Promise.all(
        running.map((call) => expect(call).rejects.toMatchObject(UNAVAILABLE)),
      );
      await held.reached;
      held.release();
      await outcomes;
      expect(configs.findCurrentCalls).toHaveLength(1);
      configs.recover("findCurrent");

      await refresh();

      expect(configs.findCurrentCalls).toHaveLength(2);
      expect(loaded.stored(WORKSPACE_A)?.config.version.value).toBe(7n);
    });
  });
});
