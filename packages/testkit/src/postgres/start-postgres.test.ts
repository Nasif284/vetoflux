import { beforeEach, describe, expect, it, vi } from "vitest";
import { DOCKER_UNAVAILABLE_MESSAGE, startPostgres } from "./start-postgres.ts";

// Docker is replaced here, so this file never needs a daemon. Only `start` matters; the builder
// methods just return the container, like the real ones.
const mocks = vi.hoisted(() => ({ start: vi.fn<() => Promise<never>>() }));

vi.mock("@testcontainers/postgresql", () => {
  class PostgreSqlContainer {
    withPassword(): this {
      return this;
    }
    withUsername(): this {
      return this;
    }
    withDatabase(): this {
      return this;
    }
    withLabels(): this {
      return this;
    }
    withCopyFilesToContainer(): this {
      return this;
    }
    withCommand(): this {
      return this;
    }
    withTmpFs(): this {
      return this;
    }
    withStartupTimeout(): this {
      return this;
    }
    withHealthCheck(): this {
      return this;
    }
    start(): Promise<never> {
      return mocks.start();
    }
  }
  return { PostgreSqlContainer };
});

describe("startPostgres", () => {
  beforeEach(() => {
    mocks.start.mockReset();
  });

  it("fails with a clear error when Docker is not reachable", async () => {
    const original = new Error("Could not find a working container runtime strategy");
    mocks.start.mockRejectedValue(original);

    const error: unknown = await startPostgres({ database: "vf_control", logins: [] }).catch(
      (caught: unknown) => caught,
    );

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

    const error: unknown = await startPostgres({ database: "vf_control", logins: [] }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBe(original);
  });

  it("rejects invalid options before Docker is touched", async () => {
    await expect(startPostgres({ database: "Bad-Name", logins: [] })).rejects.toThrow(
      /Invalid startPostgres options/,
    );

    expect(mocks.start).not.toHaveBeenCalled();
  });

  it("refuses to start when the reaper is disabled", async () => {
    vi.stubEnv("TESTCONTAINERS_RYUK_DISABLED", "true");
    try {
      await expect(startPostgres({ database: "vf_control", logins: [] })).rejects.toThrow(
        /TESTCONTAINERS_RYUK_DISABLED/,
      );
      expect(mocks.start).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
