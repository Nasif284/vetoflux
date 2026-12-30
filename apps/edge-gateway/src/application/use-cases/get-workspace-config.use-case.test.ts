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
import { GetWorkspaceConfigUseCase } from "./get-workspace-config.use-case.ts";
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

describe("GetWorkspaceConfigUseCase", () => {
  let configs: InMemoryConfigRepository;
  let loaded: InMemoryLoadedConfigRepository;
  let clock: FixedClock;
  let refresh: RefreshWorkspaceConfigUseCase;
  let useCase: GetWorkspaceConfigUseCase;

  beforeEach(() => {
    configs = new InMemoryConfigRepository();
    loaded = new InMemoryLoadedConfigRepository();
    clock = new FixedClock(START);
    refresh = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
    useCase = new GetWorkspaceConfigUseCase({ refresh, loaded, clock });
  });

  function publish(version: bigint, workspaceId = WORKSPACE_A): void {
    configs.setCurrent(workspaceId, { version: v(version), bundleHash: hashOf(version) });
    configs.setBundle(workspaceId, v(version), configAt(version, workspaceId));
  }

  function get(
    minVersion: bigint | null = null,
    workspaceId = WORKSPACE_A,
  ): Promise<WorkspaceConfig> {
    return useCase.execute({
      workspaceId,
      minVersion: minVersion === null ? null : v(minVersion),
    });
  }

  function backgroundCheck(): Promise<void> {
    return refresh.execute({ workspaceId: WORKSPACE_A, minVersion: null, onlyIfLoaded: true });
  }

  it("loads on first use, then answers from memory and counts as a use", async () => {
    publish(7n);

    const first = await get();
    const second = await get(7n);

    expect(first.version.value).toBe(7n);
    expect(second).toBe(first);
    expect(configs.findCurrentCalls).toHaveLength(1);
    expect(loaded.findCalls).toContain(WORKSPACE_A.value);
  });

  it("answers 503 when Redis is down and nothing is loaded", async () => {
    const failure = redisDown();
    configs.fail("findCurrent", failure);

    const error: unknown = await get().catch((thrown: unknown) => thrown);

    expect(error).toMatchObject(UNAVAILABLE);
    expect((error as Error).cause).toBe(failure);
  });

  it("answers 503 when nothing is published for the workspace", async () => {
    await expect(get()).rejects.toMatchObject(UNAVAILABLE);
  });

  it("answers 503 when current was last confirmed over 10 seconds ago", async () => {
    publish(7n);
    const config = await get();
    const failure = redisDown();
    configs.fail("findCurrent", failure);

    clock.advance(10_000);
    await expect(get()).resolves.toBe(config);
    expect(configs.findCurrentCalls).toHaveLength(1);

    clock.advance(1);
    const error: unknown = await get().catch((thrown: unknown) => thrown);
    expect(error).toMatchObject(UNAVAILABLE);
    expect((error as Error).cause).toBe(failure);
  });

  it("reconfirms and serves a config over 10 seconds old when Redis is up", async () => {
    publish(7n);
    const config = await get();
    clock.advance(10_001);

    await expect(get()).resolves.toBe(config);

    expect(configs.findCurrentCalls).toHaveLength(2);
    expect(configs.findBundleCalls).toHaveLength(1);
  });

  it("judges a config it just read by the time after the read", async () => {
    publish(7n);
    const held = configs.hold("findCurrent");

    const running = get();
    await held.reached;
    clock.advance(1_000);
    held.release();

    await expect(running).resolves.toMatchObject({ workspaceId: WORKSPACE_A });
  });

  it("answers 503 when reading current itself took over 10 seconds", async () => {
    publish(7n);
    const held = configs.hold("findCurrent");

    const running = get();
    await held.reached;
    clock.advance(10_001);
    held.release();

    await expect(running).rejects.toMatchObject(UNAVAILABLE);
  });

  it.each([
    [
      "SHA-256 does not match",
      () => {
        configs.fail("findBundle", EdgeGatewayErrors.configInvalid("hash does not match"));
      },
    ],
    [
      "workspace is another one",
      () => {
        configs.setBundle(WORKSPACE_A, v(7n), configAt(7n, WORKSPACE_B));
      },
    ],
    [
      "version is another one",
      () => {
        configs.setBundle(WORKSPACE_A, v(7n), configAt(6n));
      },
    ],
  ])("answers 503 and loads nothing when the bundle's %s", async (_label, breakIt) => {
    publish(7n);
    breakIt();

    await expect(get()).rejects.toMatchObject(UNAVAILABLE);

    expect(loaded.stored(WORKSPACE_A)).toBeNull();
  });

  it("never swaps to a lower version", async () => {
    publish(7n);
    const config = await get();
    publish(6n);

    await expect(backgroundCheck()).rejects.toMatchObject(UNAVAILABLE);
    await expect(get()).resolves.toBe(config);

    clock.advance(10_001);
    await expect(get()).rejects.toMatchObject(UNAVAILABLE);
    expect(loaded.stored(WORKSPACE_A)?.config).toBe(config);
    expect(configs.findBundleCalls).toHaveLength(1);
  });

  it("stops serving the old bundle 60 seconds after a newer one fails to load", async () => {
    publish(7n);
    const old = await get();
    publish(8n);
    configs.fail("findBundle", EdgeGatewayErrors.configInvalid("cannot be decoded"));
    await expect(backgroundCheck()).rejects.toMatchObject(UNAVAILABLE);

    for (let second = 5; second < 60; second += 5) {
      clock.advance(5_000);
      await expect(backgroundCheck()).rejects.toMatchObject(UNAVAILABLE);
      await expect(get()).resolves.toBe(old);
    }
    clock.advance(4_999);
    await expect(get()).resolves.toBe(old);
    clock.advance(1);
    await expect(get()).rejects.toMatchObject(UNAVAILABLE);

    configs.recover("findBundle");
    await expect(get()).resolves.toMatchObject({ version: v(8n) });
  });

  it("reloads once when keyidx is ahead, then answers 503", async () => {
    publish(7n);
    await get();

    const error: unknown = await get(8n).catch((thrown: unknown) => thrown);

    expect(error).toMatchObject(UNAVAILABLE);
    expect((error as Error).cause).toBeUndefined();
    expect(configs.findCurrentCalls).toHaveLength(2);
  });

  it("serves the newer version when the reload catches up with keyidx", async () => {
    publish(7n);
    await get();
    publish(8n);

    await expect(get(8n)).resolves.toMatchObject({ version: v(8n) });
  });

  it("reads current again when its bundle is gone", async () => {
    publish(7n);
    configs.removeBundle(WORKSPACE_A, v(7n));
    const held = configs.hold("findBundle");

    const running = get();
    await held.reached;
    publish(8n);
    held.release();

    await expect(running).resolves.toMatchObject({ version: v(8n) });
  });

  it("loads a bundle once for many requests at the same time", async () => {
    publish(7n);
    const held = configs.hold("findCurrent");

    const running = Array.from({ length: 20 }, () => get());
    await held.reached;
    held.release();
    const results = await Promise.all(running);

    expect(new Set(results).size).toBe(1);
    expect(configs.findCurrentCalls).toHaveLength(1);
    expect(configs.findBundleCalls).toHaveLength(1);
  });

  it("never returns another workspace's config", async () => {
    publish(7n);
    await get();

    await expect(get(null, WORKSPACE_B)).rejects.toMatchObject(UNAVAILABLE);

    publish(3n, WORKSPACE_B);
    await expect(get(null, WORKSPACE_B)).resolves.toMatchObject({ workspaceId: WORKSPACE_B });
    await expect(get()).resolves.toMatchObject({ workspaceId: WORKSPACE_A });
  });
});
