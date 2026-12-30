import { createLogger } from "@vetoflux/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WORKSPACE_ID } from "../../../test/builders/workspace-config.builder.ts";
import { FakeSubscriberConnection } from "../../../test/fakes/services/fake-subscriber-connection.ts";
import { FakeRefreshWorkspaceConfig } from "../../../test/fakes/use-cases/fake-refresh-workspace-config.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { ConfigChangedSubscriber } from "./config-changed.subscriber.ts";

const CHANNEL = "cfg:v1:changed";
const WARN = 40;
const ERROR = 50;
const MARKER = "leak-marker";

function changed(version: unknown = "8", workspaceId: unknown = WORKSPACE_ID): string {
  return JSON.stringify({ workspace_id: workspaceId, config_version: version });
}

function inputFor(version: bigint) {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE_ID),
    minVersion: ConfigVersion.create(version),
    onlyIfLoaded: true,
  };
}

// Lets settled promises run their handlers.
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("ConfigChangedSubscriber", () => {
  let connection: FakeSubscriberConnection;
  let refresh: FakeRefreshWorkspaceConfig;
  let lines: string[];
  let subscriber: ConfigChangedSubscriber;

  beforeEach(() => {
    connection = new FakeSubscriberConnection();
    refresh = new FakeRefreshWorkspaceConfig();
    lines = [];
    const logger = createLogger({
      service: "edge-gateway",
      level: "debug",
      destination: { write: (line) => lines.push(line) },
    });
    subscriber = new ConfigChangedSubscriber({ connection, refresh, logger });
  });

  function logged(minLevel: number): Record<string, unknown>[] {
    return lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => Number(entry["level"]) >= minLevel);
  }

  describe("subscribing", () => {
    it("subscribes when the connection is ready, not before", async () => {
      subscriber.start();
      await flush();
      expect(connection.subscribeCalls).toStrictEqual([]);

      connection.emitReady();
      await flush();

      expect(connection.subscribeCalls).toStrictEqual([CHANNEL]);
    });

    it("subscribes again after every reconnect", async () => {
      subscriber.start();

      connection.emitReady();
      connection.emitReady();
      connection.emitReady();
      await flush();

      expect(connection.subscribeCalls).toStrictEqual([CHANNEL, CHANNEL, CHANNEL]);
    });
  });

  describe("a message it refuses", () => {
    const cases: [string, string][] = [
      ["is not JSON", `${MARKER} {`],
      ["is JSON null", "null"],
      ["is an array", `["${MARKER}"]`],
      ["has no workspace_id", `{"config_version":"8","note":"${MARKER}"}`],
      ["has no config_version", `{"workspace_id":"${WORKSPACE_ID}","note":"${MARKER}"}`],
      ["has the version as a number", changed(8)],
      ["has a leading zero in the version", changed("08")],
      ["has version zero", changed("0")],
      ["has a space in the version", changed(" 8")],
      ["has a version that is not a number", changed(MARKER)],
      ["has a bad UUID", changed("8", MARKER)],
      ["is over 1024 characters", changed().padEnd(1025, " ")],
    ];

    it.each(cases)("warns once, without the text, when it %s", async (_label, message) => {
      subscriber.start();

      expect(() => {
        connection.emitMessage(CHANNEL, message);
      }).not.toThrow();
      await flush();

      expect(refresh.inputs).toStrictEqual([]);
      expect(logged(WARN)).toHaveLength(1);
      expect(logged(WARN)[0]?.["level"]).toBe(WARN);
      const output = lines.join("");
      expect(output).not.toContain(MARKER);
      expect(output).not.toContain(JSON.stringify(message).slice(1, -1));
    });
  });

  describe("a valid message", () => {
    it("asks once for that version of a loaded workspace", async () => {
      subscriber.start();

      connection.emitMessage(CHANNEL, changed("8"));
      await flush();

      expect(refresh.inputs).toStrictEqual([inputFor(8n)]);
      expect(logged(WARN)).toStrictEqual([]);
    });

    it("keeps a version above the exact range of a number", async () => {
      subscriber.start();

      connection.emitMessage(CHANNEL, changed("9007199254740993"));
      await flush();

      expect(refresh.inputs).toStrictEqual([inputFor(9007199254740993n)]);
    });

    it("is still read at exactly 1024 characters", async () => {
      subscriber.start();

      connection.emitMessage(CHANNEL, changed().padEnd(1024, " "));
      await flush();

      expect(refresh.inputs).toStrictEqual([inputFor(8n)]);
    });

    it("is ignored on another channel", async () => {
      subscriber.start();

      connection.emitMessage("cfg:v1:other", changed("9"));
      connection.emitMessage(CHANNEL, changed("8"));
      await flush();

      expect(refresh.inputs).toStrictEqual([inputFor(8n)]);
    });
  });

  describe("when the refresh fails", () => {
    const rejections: unknown[] = [];
    const record = (reason: unknown): void => {
      rejections.push(reason);
    };

    beforeEach(() => {
      rejections.length = 0;
      process.on("unhandledRejection", record);
    });

    afterEach(() => {
      process.off("unhandledRejection", record);
    });

    it.each([
      [
        "a domain error",
        EdgeGatewayErrors.gatewayUnavailable(new Error("redis down")),
        "redis down",
      ],
      ["an unexpected error", new TypeError("password=hunter2"), "unexpected TypeError"],
    ])("logs %s and handles the next message", async (_label, failure, reason) => {
      subscriber.start();
      refresh.fail(failure);

      connection.emitMessage(CHANNEL, changed("8"));
      await flush();

      expect(logged(ERROR)).toHaveLength(1);
      expect(logged(ERROR)[0]).toMatchObject({
        workspace_id: WORKSPACE_ID,
        config_version: "8",
        reason,
      });
      expect(lines.join("")).not.toContain("hunter2");
      expect(rejections).toStrictEqual([]);

      refresh.recover();
      connection.emitMessage(CHANNEL, changed("9"));
      await flush();

      expect(refresh.inputs).toStrictEqual([inputFor(8n), inputFor(9n)]);
      expect(logged(ERROR)).toHaveLength(1);
    });
  });

  describe("when subscribing fails", () => {
    // ioredis puts the command and its arguments on the error object.
    const failure = Object.assign(new Error("Connection is closed."), {
      command: { name: "subscribe", args: ["hunter2"] },
    });

    beforeEach(() => {
      vi.useFakeTimers();
      connection.failSubscribe(failure);
      subscriber.start();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function becomeReady(): Promise<void> {
      connection.emitReady();
      await vi.advanceTimersByTimeAsync(0);
    }

    it("logs it without the command arguments", async () => {
      await becomeReady();

      expect(logged(WARN).length).toBeGreaterThan(0);
      expect(lines.join("")).not.toContain("hunter2");
    });

    it("tries again every second until it works", async () => {
      await becomeReady();

      await vi.advanceTimersByTimeAsync(999);
      expect(connection.subscribeCalls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(connection.subscribeCalls).toStrictEqual([CHANNEL, CHANNEL]);

      connection.recover();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(connection.subscribeCalls).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(connection.subscribeCalls).toHaveLength(3);
    });

    it("does not retry after a later ready has subscribed", async () => {
      await becomeReady();
      connection.recover();

      await becomeReady();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(connection.subscribeCalls).toHaveLength(2);
    });

    it("keeps one retry chain when ready fires while one is pending", async () => {
      await becomeReady();
      await vi.advanceTimersByTimeAsync(500);
      await becomeReady();
      await becomeReady();
      const before = connection.subscribeCalls.length;

      await vi.advanceTimersByTimeAsync(5_000);

      expect(connection.subscribeCalls.length - before).toBeGreaterThanOrEqual(4);
      expect(connection.subscribeCalls.length - before).toBeLessThanOrEqual(5);
      expect(vi.getTimerCount()).toBe(1);
    });

    it("drops a pending retry on stop", async () => {
      await becomeReady();

      subscriber.stop();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(connection.subscribeCalls).toHaveLength(1);
    });

    it("does not retry a subscribe that fails after stop", async () => {
      connection.recover();
      connection.hangSubscribe();
      await becomeReady();

      subscriber.stop();
      connection.hung[0]?.reject(failure);
      await vi.advanceTimersByTimeAsync(10_000);

      expect(connection.subscribeCalls).toHaveLength(1);
    });
  });

  describe("after stop", () => {
    it("ignores messages and ready events", async () => {
      subscriber.start();
      subscriber.stop();

      connection.emitReady();
      connection.emitMessage(CHANNEL, changed("8"));
      connection.emitMessage(CHANNEL, "not json");
      await flush();

      expect(connection.subscribeCalls).toStrictEqual([]);
      expect(refresh.inputs).toStrictEqual([]);
    });
  });
});
