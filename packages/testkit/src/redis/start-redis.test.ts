import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOCKER_UNAVAILABLE_MESSAGE } from "../postgres/start-postgres.ts";
import { buildAclFile } from "./acl-file.ts";
import { startRedis } from "./start-redis.ts";

const mocks = vi.hoisted(() => ({
  start: vi.fn<() => Promise<unknown>>(),
  stop: vi.fn<() => Promise<void>>(),
  copy: vi.fn<(files: { content: unknown; target: string }[]) => void>(),
  command: vi.fn<(command: string[]) => void>(),
}));

vi.mock("@testcontainers/postgresql", () => ({ PostgreSqlContainer: vi.fn() }));

vi.mock("testcontainers", () => {
  class GenericContainer {
    withLabels(): this {
      return this;
    }
    withCopyContentToContainer(files: { content: unknown; target: string }[]): this {
      mocks.copy(files);
      return this;
    }
    withCommand(command: string[]): this {
      mocks.command(command);
      return this;
    }
    withExposedPorts(): this {
      return this;
    }
    withTmpFs(): this {
      return this;
    }
    withWaitStrategy(): this {
      return this;
    }
    withStartupTimeout(): this {
      return this;
    }
    start(): Promise<unknown> {
      return mocks.start();
    }
  }
  const strategy = {
    withStartupTimeout(): unknown {
      return this;
    },
  };
  const Wait = {
    forLogMessage: () => strategy,
    forListeningPorts: () => strategy,
    forAll: () => strategy,
  };
  return { GenericContainer, Wait };
});

const startedContainer = {
  getHost: () => "localhost",
  getMappedPort: () => 49_999,
  getFirstMappedPort: () => 49_999,
  stop: mocks.stop,
};

function passwordOf(url: string): string {
  return new URL(url).password;
}

describe("startRedis", () => {
  beforeEach(() => {
    mocks.start.mockReset().mockResolvedValue(startedContainer);
    mocks.stop.mockReset().mockResolvedValue(undefined);
    mocks.copy.mockReset();
    mocks.command.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns URLs for default, s4_control and s1_gateway with random 64 hex passwords", async () => {
    const first = await startRedis();
    const second = await startRedis();

    expect(first.adminUrl).toMatch(/^redis:\/\/default:[0-9a-f]{64}@localhost:49999$/);
    expect(first.s4ControlUrl).toMatch(/^redis:\/\/s4_control:[0-9a-f]{64}@localhost:49999$/);
    expect(first.s1GatewayUrl).toMatch(/^redis:\/\/s1_gateway:[0-9a-f]{64}@localhost:49999$/);
    const passwords = [first, second].flatMap((redis) => [
      passwordOf(redis.adminUrl),
      passwordOf(redis.s4ControlUrl),
      passwordOf(redis.s1GatewayUrl),
    ]);
    expect(new Set(passwords).size).toBe(6);
  });

  it("copies an ACL file holding the same passwords as the URLs", async () => {
    const redis = await startRedis();

    expect(redis.s1GatewayUrl).toBeDefined();
    const files = mocks.copy.mock.calls.flatMap(([copied]) => copied);
    expect(files.map((file) => file.content)).toContain(
      buildAclFile({
        admin: passwordOf(redis.adminUrl),
        s4Control: passwordOf(redis.s4ControlUrl),
        s1Gateway: passwordOf(redis.s1GatewayUrl),
      }),
    );
  });

  it("puts no password in the container command", async () => {
    const redis = await startRedis();

    expect(mocks.command).toHaveBeenCalled();
    const command = JSON.stringify(mocks.command.mock.calls);
    expect(command).not.toContain(passwordOf(redis.adminUrl));
    expect(command).not.toContain(passwordOf(redis.s4ControlUrl));
    expect(redis.s1GatewayUrl).toBeDefined();
    expect(command).not.toContain(passwordOf(redis.s1GatewayUrl));
  });

  it("stop is idempotent", async () => {
    const redis = await startRedis();

    await redis.stop();
    await expect(redis.stop()).resolves.toBeUndefined();

    expect(mocks.stop).toHaveBeenCalledTimes(1);
  });

  it("fails with a clear error when Docker is not reachable", async () => {
    const original = new Error("Could not find a working container runtime strategy");
    mocks.start.mockRejectedValue(original);

    const error: unknown = await startRedis().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) {
      throw new Error("expected an Error");
    }
    expect(error.message).toBe(DOCKER_UNAVAILABLE_MESSAGE);
    expect(error.cause).toBe(original);
  });

  it("rethrows any other start error unchanged", async () => {
    const original = new Error("pull access denied");
    mocks.start.mockRejectedValue(original);

    const error: unknown = await startRedis().catch((caught: unknown) => caught);

    expect(error).toBe(original);
  });

  it("refuses to start when the reaper is disabled", async () => {
    vi.stubEnv("TESTCONTAINERS_RYUK_DISABLED", "true");

    await expect(startRedis()).rejects.toThrow(/TESTCONTAINERS_RYUK_DISABLED/);
    expect(mocks.start).not.toHaveBeenCalled();
  });
});
