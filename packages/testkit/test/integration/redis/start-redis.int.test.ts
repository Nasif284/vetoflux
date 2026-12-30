import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRedis, type IStartedRedis } from "../../../src/redis/start-redis.ts";

const OK = "+OK\r\n";
const SOCKET_TIMEOUT_MS = 5_000;

/** Sends inline commands then QUIT on one connection and returns everything Redis answered. */
function exchange(url: string, commands: string[]): Promise<string> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    let reply = "";
    const socket = connect({ host: hostname, port: Number(port) }, () => {
      socket.write([...commands, "QUIT"].map((command) => `${command}\r\n`).join(""));
    });
    socket.setEncoding("utf8");
    socket.setTimeout(SOCKET_TIMEOUT_MS, () => {
      socket.destroy(new Error("redis socket timed out"));
    });
    socket.on("data", (chunk: string) => {
      reply += chunk;
    });
    socket.on("error", reject);
    socket.on("close", () => {
      resolve(reply);
    });
  });
}

/** Runs one command as the user in the URL and returns its raw reply. */
async function run(url: string, command: string): Promise<string> {
  const { username, password } = new URL(url);
  const reply = await exchange(url, [`AUTH ${username} ${password}`, command]);
  if (!reply.startsWith(OK) || !reply.endsWith(OK)) {
    throw new Error("AUTH or QUIT was not answered with +OK");
  }
  return reply.slice(OK.length, -OK.length);
}

async function loadScript(url: string, source: string): Promise<string> {
  const reply = await run(url, `SCRIPT LOAD "${source}"`);
  const sha = /^\$40\r\n([0-9a-f]{40})\r\n$/.exec(reply)?.[1];
  if (sha === undefined) {
    throw new Error(`SCRIPT LOAD failed: ${reply}`);
  }
  return sha;
}

/** The seeded cfg:* values and their TTLs, as the admin sees them. */
async function seededCfg(url: string): Promise<string[]> {
  return [
    await run(url, "GET cfg:v1:gw:string"),
    await run(url, "HGET cfg:v1:gw:hash config_version"),
    await run(url, "TTL cfg:v1:gw:string"),
    await run(url, "TTL cfg:v1:gw:hash"),
  ];
}

describe("startRedis", () => {
  let redis: IStartedRedis;

  beforeAll(async () => {
    redis = await startRedis();
    await run(redis.adminUrl, "HSET sess:v1:x field secret");
    await run(redis.adminUrl, "SET sess:v1:string secret");
    await run(redis.adminUrl, "SET cfg:v1:gw:string original");
    await run(redis.adminUrl, "HSET cfg:v1:gw:hash config_version 1");
  });

  afterAll(async () => {
    await redis.stop();
  });

  it("refuses an unauthenticated command", async () => {
    const reply = await exchange(redis.adminUrl, ["PING"]);

    expect(reply).toMatch(/^-NOAUTH /);
  });

  it.each(["default", "s4_control", "s1_gateway"])(
    "refuses a wrong password for %s",
    async (user) => {
      const reply = await exchange(redis.adminUrl, [`AUTH ${user} ${"0".repeat(64)}`]);

      expect(reply).toMatch(/^-WRONGPASS /);
    },
  );

  it("gives the three users different passwords", () => {
    const urls = [redis.adminUrl, redis.s4ControlUrl, redis.s1GatewayUrl];

    expect(new Set(urls.map((url) => new URL(url).password)).size).toBe(3);
  });

  it("answers PING to the admin", async () => {
    expect(await run(redis.adminUrl, "PING")).toBe("+PONG\r\n");
  });

  it("runs Redis 7.2.17", async () => {
    expect(await run(redis.adminUrl, "INFO server")).toContain("redis_version:7.2.17\r\n");
  });

  it("lets s4_control write, read, expire and delete cfg:* keys", async () => {
    const url = redis.s4ControlUrl;

    expect(await run(url, "SET cfg:v1:set value")).toBe(OK);
    expect(await run(url, "HSET cfg:v1:hash config_version 1")).toBe(":1\r\n");
    expect(await run(url, "HGET cfg:v1:hash config_version")).toBe("$1\r\n1\r\n");
    expect(await run(url, "EXPIRE cfg:v1:set 60")).toBe(":1\r\n");
    expect(await run(url, "DEL cfg:v1:set")).toBe(":1\r\n");
  });

  it("lets s4_control load a script and run it on a cfg:* key", async () => {
    const sha = await loadScript(
      redis.s4ControlUrl,
      "return redis.call('hset', KEYS[1], 'config_version', ARGV[1])",
    );

    expect(await run(redis.s4ControlUrl, `EVALSHA ${sha} 1 cfg:v1:script 2`)).toBe(":1\r\n");
  });

  it("lets s4_control publish cfg:v1:changed and ping", async () => {
    expect(await run(redis.s4ControlUrl, "PUBLISH cfg:v1:changed 1")).toBe(":0\r\n");
    expect(await run(redis.s4ControlUrl, "PING")).toBe("+PONG\r\n");
  });

  it.each([
    "SET sess:v1:x value",
    "HGET sess:v1:x field",
    "PUBLISH apr:v1:done 1",
    "SUBSCRIBE cfg:v1:changed",
    "KEYS *",
    "SCAN 0",
    "GET cfg:v1:hash",
    "FLUSHALL",
    "FLUSHDB",
    "CONFIG GET requirepass",
    'EVAL "return 1" 0',
    "ACL LIST",
    "SCRIPT FLUSH",
  ])("refuses s4_control %s", async (command) => {
    expect(await run(redis.s4ControlUrl, command)).toMatch(/^-NOPERM /);
  });

  it("refuses s4_control DEBUG", async () => {
    // Redis may reject DEBUG as a protected command before it reaches the ACL check.
    const reply = await run(redis.s4ControlUrl, "DEBUG OBJECT cfg:v1:hash");

    expect(reply).toMatch(/^-(NOPERM |ERR DEBUG command not allowed)/);
  });

  it("refuses a script of s4_control that reaches a sess:* key", async () => {
    const sha = await loadScript(
      redis.s4ControlUrl,
      "return redis.call('hget', 'sess:v1:x', 'field')",
    );

    const reply = await run(redis.s4ControlUrl, `EVALSHA ${sha} 0`);

    expect(reply).toMatch(/^-.*(NOPERM|ACL failure|[Nn]o permissions)/);
    expect(reply).not.toContain("secret");
  });

  it("refuses s4_control EVALSHA with a sess:* key", async () => {
    const sha = await loadScript(redis.s4ControlUrl, "return redis.call('hget', KEYS[1], 'field')");

    expect(await run(redis.s4ControlUrl, `EVALSHA ${sha} 1 sess:v1:x`)).toMatch(/^-NOPERM /);
  });

  it("lets s1_gateway read cfg:* strings and hashes and ping", async () => {
    const url = redis.s1GatewayUrl;

    expect(await run(url, "GET cfg:v1:gw:string")).toBe("$8\r\noriginal\r\n");
    expect(await run(url, "HMGET cfg:v1:gw:hash config_version")).toBe("*1\r\n$1\r\n1\r\n");
    expect(await run(url, "PING")).toBe("+PONG\r\n");
  });

  it("lets s1_gateway subscribe to cfg:v1:changed", async () => {
    const reply = await run(redis.s1GatewayUrl, "SUBSCRIBE cfg:v1:changed");

    expect(reply).toBe("*3\r\n$9\r\nsubscribe\r\n$14\r\ncfg:v1:changed\r\n:1\r\n");
  });

  it.each([
    "SET cfg:v1:gw:string changed",
    "HSET cfg:v1:gw:hash config_version 2",
    "DEL cfg:v1:gw:string",
    "DEL cfg:v1:gw:hash",
    "EXPIRE cfg:v1:gw:string 60",
    "EXPIRE cfg:v1:gw:hash 60",
  ])("s1_gateway cannot write cfg keys, scan, flush or read other key areas: %s", async (cmd) => {
    expect(await run(redis.s1GatewayUrl, cmd)).toMatch(/^-NOPERM /);
    expect(await seededCfg(redis.adminUrl)).toEqual([
      "$8\r\noriginal\r\n",
      "$1\r\n1\r\n",
      ":-1\r\n",
      ":-1\r\n",
    ]);
  });

  it.each([
    "GET sess:v1:string",
    "HMGET sess:v1:x field",
    "KEYS *",
    "SCAN 0",
    "FLUSHALL",
    "FLUSHDB",
  ])("s1_gateway cannot write cfg keys, scan, flush or read other key areas: %s", async (cmd) => {
    expect(await run(redis.s1GatewayUrl, cmd)).toMatch(/^-NOPERM /);
  });

  it.each([
    "PUBLISH cfg:v1:changed 1",
    "SUBSCRIBE apr:v1:done",
    "PSUBSCRIBE *",
    "CONFIG GET requirepass",
    'EVAL "return 1" 0',
    'SCRIPT LOAD "return 1"',
    "ACL LIST",
    "HGETALL cfg:v1:gw:hash",
    "HGET cfg:v1:gw:hash config_version",
  ])("refuses s1_gateway %s", async (command) => {
    expect(await run(redis.s1GatewayUrl, command)).toMatch(/^-NOPERM /);
  });
});

describe("startRedis stop", () => {
  it("stop is idempotent and the port refuses connections afterwards", async () => {
    const started = await startRedis();

    await started.stop();
    await expect(started.stop()).resolves.toBeUndefined();

    await expect(exchange(started.adminUrl, ["PING"])).rejects.toThrow();
  });
});
