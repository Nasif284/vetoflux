import { connect } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOCKER_UNAVAILABLE_MESSAGE } from "../postgres/start-postgres.ts";
import { startKafka, type IStartedKafka } from "./start-kafka.ts";
import { TcpForwarder } from "./tcp-forwarder.ts";

const mocks = vi.hoisted(() => ({
  start: vi.fn<() => Promise<unknown>>(),
  stop: vi.fn<() => Promise<void>>(),
  exec: vi.fn<(command: string[]) => Promise<unknown>>(),
}));

vi.mock("@testcontainers/postgresql", () => ({ PostgreSqlContainer: vi.fn() }));

vi.mock("testcontainers", () => {
  class GenericContainer {
    withLabels(): this {
      return this;
    }
    withEnvironment(): this {
      return this;
    }
    withCopyContentToContainer(): this {
      return this;
    }
    withCommand(): this {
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
    forSuccessfulCommand: () => strategy,
    forAll: () => strategy,
  };
  return { GenericContainer, Wait };
});

const startedContainer = {
  getHost: () => "localhost",
  getMappedPort: () => 49_999,
  getFirstMappedPort: () => 49_999,
  exec: mocks.exec,
  stop: mocks.stop,
};

function portOf(bootstrapServer: string): number {
  return Number(bootstrapServer.split(":")[1]);
}

function reach(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port }, () => {
      socket.destroy();
      resolve();
    });
    socket.on("error", reject);
  });
}

describe("startKafka", () => {
  const started: IStartedKafka[] = [];

  async function start(): Promise<IStartedKafka> {
    const kafka = await startKafka();
    started.push(kafka);
    return kafka;
  }

  beforeEach(() => {
    mocks.start.mockReset().mockResolvedValue(startedContainer);
    mocks.stop.mockReset().mockResolvedValue(undefined);
    mocks.exec.mockReset().mockResolvedValue({ exitCode: 0, output: "", stdout: "", stderr: "" });
  });

  afterEach(async () => {
    await Promise.all(started.splice(0).map((kafka) => kafka.stop()));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("gives a local forwarder port as the bootstrap server", async () => {
    const kafka = await start();

    expect(kafka.bootstrapServer).toMatch(/^localhost:\d+$/);
    expect(portOf(kafka.bootstrapServer)).not.toBe(49_999);
    await expect(reach(portOf(kafka.bootstrapServer))).resolves.toBeUndefined();
  });

  it.each(["", "has space", "semi;colon", "$(id)", "a/b", "topic\n", "a".repeat(250)])(
    "refuses the topic name %j before running anything",
    async (name) => {
      const kafka = await start();
      mocks.exec.mockClear();

      await expect(kafka.createTopic(name, { partitions: 1 })).rejects.toThrow();

      expect(mocks.exec).not.toHaveBeenCalled();
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses %s partitions before running anything",
    async (partitions) => {
      const kafka = await start();
      mocks.exec.mockClear();

      await expect(kafka.createTopic("audit.events", { partitions })).rejects.toThrow();

      expect(mocks.exec).not.toHaveBeenCalled();
    },
  );

  it("passes a valid name and partition count as separate arguments", async () => {
    const kafka = await start();
    mocks.exec.mockClear();
    const name = `Az09._-${"a".repeat(242)}`;

    await kafka.createTopic(name, { partitions: 3 });

    expect(mocks.exec).toHaveBeenCalledTimes(1);
    expect(mocks.exec.mock.calls[0]?.[0]).toEqual(expect.arrayContaining([name, "3"]));
  });

  it("fails when the topic command fails", async () => {
    const kafka = await start();
    mocks.exec.mockResolvedValue({ exitCode: 1, output: "already exists", stdout: "", stderr: "" });

    await expect(kafka.createTopic("audit.events", { partitions: 1 })).rejects.toThrow(
      "already exists",
    );
  });

  it("stop is idempotent and closes the forwarder", async () => {
    const kafka = await start();

    await kafka.stop();
    await expect(kafka.stop()).resolves.toBeUndefined();

    expect(mocks.stop).toHaveBeenCalledTimes(1);
    await expect(reach(portOf(kafka.bootstrapServer))).rejects.toThrow(/ECONNREFUSED/);
  });

  it("closes the forwarder when the container fails to start", async () => {
    const open = vi.spyOn(TcpForwarder, "open");
    const original = new Error("pull access denied");
    mocks.start.mockRejectedValue(original);

    await expect(startKafka()).rejects.toBe(original);

    expect(open).toHaveBeenCalledTimes(1);
    const forwarder = await (open.mock.results[0]?.value as Promise<TcpForwarder>);
    await expect(reach(forwarder.port)).rejects.toThrow(/ECONNREFUSED/);
  });

  it("fails with a clear error when Docker is not reachable", async () => {
    const original = new Error("Could not find a working container runtime strategy");
    mocks.start.mockRejectedValue(original);

    const error: unknown = await startKafka().catch((caught: unknown) => caught);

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

    const error: unknown = await startKafka().catch((caught: unknown) => caught);

    expect(error).toBe(original);
  });

  it("refuses to start when the reaper is disabled", async () => {
    vi.stubEnv("TESTCONTAINERS_RYUK_DISABLED", "true");

    await expect(startKafka()).rejects.toThrow(/TESTCONTAINERS_RYUK_DISABLED/);
    expect(mocks.start).not.toHaveBeenCalled();
  });
});
