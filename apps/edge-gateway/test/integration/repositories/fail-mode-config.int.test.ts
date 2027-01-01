import { createHash } from "node:crypto";
import { ErrorCodes } from "@vetoflux/errors";
import { encodeWorkspaceConfig, FailMode } from "@vetoflux/proto";
import { startRedis, type IStartedRedis } from "@vetoflux/testkit/redis";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GetWorkspaceConfigUseCase } from "../../../src/application/use-cases/get-workspace-config.use-case.ts";
import { RefreshWorkspaceConfigUseCase } from "../../../src/application/use-cases/refresh-workspace-config.use-case.ts";
import { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";
import { InMemoryLoadedConfigRepository } from "../../../src/infrastructure/repositories/in-memory-loaded-config.repository.ts";
import { RedisConfigRepository } from "../../../src/infrastructure/repositories/redis-config.repository.ts";
import { aBundleMessage, aHeaderMessage } from "../../builders/bundle-message.builder.ts";
import { WORKSPACE_ID } from "../../builders/workspace-config.builder.ts";
import { FixedClock } from "../../fakes/services/fixed-clock.ts";
import { clientFor } from "../redis-clients.ts";

const WORKSPACE = WorkspaceId.create(WORKSPACE_ID);
const UNAVAILABLE = { code: ErrorCodes.GATEWAY_UNAVAILABLE };
const UNKNOWN: number = 99;
const BAD_MODES = [
  ["an unset", "failModeReadTools", FailMode.FAIL_MODE_UNSPECIFIED],
  ["an unknown", "failModeReadTools", UNKNOWN as FailMode],
  ["an unset", "failModeWriteTools", FailMode.FAIL_MODE_UNSPECIFIED],
  ["an unknown", "failModeWriteTools", UNKNOWN as FailMode],
] as const;

describe("a published bundle with a bad fail mode", () => {
  let redis: IStartedRedis;
  let admin: Redis;
  let gateway: Redis;
  let clock: FixedClock;
  let refresh: RefreshWorkspaceConfigUseCase;
  let getConfig: GetWorkspaceConfigUseCase;

  beforeAll(async () => {
    redis = await startRedis();
    admin = await clientFor(redis.adminUrl);
    gateway = await clientFor(redis.s1GatewayUrl);
  });

  beforeEach(async () => {
    await admin.flushall();
    const configs = new RedisConfigRepository(gateway);
    const loaded = new InMemoryLoadedConfigRepository();
    clock = new FixedClock(new Date("2026-12-31T12:00:00.000Z"));
    refresh = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
    getConfig = new GetWorkspaceConfigUseCase({ refresh, loaded, clock });
  });

  afterAll(async () => {
    gateway.disconnect();
    admin.disconnect();
    await redis.stop();
  });

  // The hash always matches, so only the fail mode can be the reason for a refusal.
  async function publish(
    configVersion: bigint,
    modes: Partial<Record<"failModeReadTools" | "failModeWriteTools", FailMode>> = {},
  ): Promise<void> {
    const header = aHeaderMessage({ configVersion, ...modes });
    const bytes = Buffer.from(encodeWorkspaceConfig(aBundleMessage({ header })));
    const prefix = `cfg:v1:{${WORKSPACE_ID}}`;
    await admin.set(`${prefix}:bundle:${configVersion.toString()}`, bytes);
    await admin.hset(`${prefix}:current`, {
      config_version: configVersion.toString(),
      bundle_hash: createHash("sha256").update(bytes).digest("hex"),
    });
  }

  const currentConfig = () => getConfig.execute({ workspaceId: WORKSPACE, minVersion: null });
  const backgroundCheck = () =>
    refresh.execute({ workspaceId: WORKSPACE, minVersion: null, onlyIfLoaded: true });

  it.each(BAD_MODES)("refuses a bundle with %s %s", async (_problem, field, mode) => {
    await publish(1n, { [field]: mode });

    await expect(
      refresh.execute({ workspaceId: WORKSPACE, minVersion: null, onlyIfLoaded: false }),
    ).rejects.toMatchObject({
      ...UNAVAILABLE,
      cause: { message: expect.stringContaining("unknown or unset fail mode") as string },
    });
  });

  it.each(BAD_MODES)(
    "refuses to give a config when the first bundle has %s %s, until a good one follows",
    async (_problem, field, mode) => {
      await publish(1n, { [field]: mode });
      await expect(currentConfig()).rejects.toMatchObject(UNAVAILABLE);

      await publish(2n);
      await expect(currentConfig()).resolves.toMatchObject({ version: { value: 2n } });
    },
  );

  it.each(BAD_MODES)(
    "keeps the last good config for 60 seconds after a bundle with %s %s, then refuses",
    async (_problem, field, mode) => {
      await publish(1n);
      const good = await currentConfig();
      await publish(2n, { [field]: mode });
      await expect(backgroundCheck()).rejects.toMatchObject(UNAVAILABLE);

      for (let second = 5; second < 60; second += 5) {
        clock.advance(5_000);
        await expect(backgroundCheck()).rejects.toMatchObject(UNAVAILABLE);
        await expect(currentConfig()).resolves.toBe(good);
      }
      clock.advance(4_999);
      await expect(currentConfig()).resolves.toBe(good);
      clock.advance(1);

      await expect(currentConfig()).rejects.toMatchObject(UNAVAILABLE);
    },
  );
});
