import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from "vitest";

const execFileAsync = promisify(execFile);

const APP_ROOT = join(import.meta.dirname, "..", "..");
// The TypeScript compiler's own entry file, run with this Node: no shell in between.
const TSC_CLI = createRequire(import.meta.url).resolve("typescript/lib/tsc.js");

interface Exit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

/** A running `node main.js`, with everything it printed kept in memory. */
class RunningMain {
  readonly #child: ChildProcess;
  #output = "";
  readonly exited: Promise<Exit>;

  constructor(entryFile: string, env: Record<string, string>) {
    // An explicit, minimal environment: nothing leaks in from the test runner.
    this.#child = spawn(process.execPath, [entryFile], { env, stdio: ["ignore", "pipe", "pipe"] });
    const collect = (chunk: Buffer): void => {
      this.#output += chunk.toString("utf8");
    };
    this.#child.stdout?.on("data", collect);
    this.#child.stderr?.on("data", collect);
    this.exited = new Promise((resolve) => {
      this.#child.once("close", (code, signal) => {
        resolve({ code, signal });
      });
    });
  }

  output(): string {
    return this.#output;
  }

  /** Every complete stdout/stderr line that is a JSON object, parsed. */
  logEntries(): Record<string, unknown>[] {
    const entries: Record<string, unknown>[] = [];
    for (const line of this.#output.split("\n")) {
      try {
        const parsed: unknown = JSON.parse(line);
        if (typeof parsed === "object" && parsed !== null) {
          entries.push(parsed as Record<string, unknown>);
        }
      } catch {
        // Not JSON (for example a Node warning): ignored here, still part of output().
      }
    }
    return entries;
  }

  signal(name: NodeJS.Signals): void {
    this.#child.kill(name);
  }

  kill(): void {
    this.#child.kill("SIGKILL");
  }

  /** Resolves with the exit, or rejects with the output so far when it takes too long. */
  async waitForExit(timeoutMs: number): Promise<Exit> {
    const timeout = new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        reject(
          new Error(
            `process still running after ${String(timeoutMs)} ms. Output:\n${this.#output}`,
          ),
        );
      }, timeoutMs).unref();
    });
    return Promise.race([this.exited, timeout]);
  }

  /** Polls until the check passes; fails early when the process exits first. */
  async waitUntil(check: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    const state = { exited: false };
    void this.exited.then(() => {
      state.exited = true;
    });
    while (Date.now() < deadline) {
      if (await check()) return;
      if (state.exited) throw new Error(`process exited early. Output:\n${this.#output}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`condition not met within ${String(timeoutMs)} ms. Output:\n${this.#output}`);
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  if (address === null || typeof address === "string") {
    throw new Error("test setup: could not read a free port");
  }
  return address.port;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function passwordOf(databaseUrl: string): string {
  return decodeURIComponent(new URL(databaseUrl).password);
}

async function isHealthy(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/healthz`);
    return response.status === 200;
  } catch {
    return false;
  }
}

describe("main.ts as a real process", () => {
  const { adminUrl, urls } = inject("postgres");
  const appUrl = requireUrl(urls, "s4_app");
  // Inside the app folder, so the compiled file finds this app's node_modules.
  let buildDir = "";
  let running: RunningMain | undefined;

  async function startMain(overrides: Record<string, string | undefined>): Promise<{
    main: RunningMain;
    port: number;
  }> {
    const port = await freePort();
    const defaults: Record<string, string> = {
      PATH: process.env["PATH"] ?? "",
      HOST: "127.0.0.1",
      PORT: String(port),
      DATABASE_URL: appUrl,
      DASHBOARD_ORIGIN: "http://localhost:5173",
      TRUSTED_PROXY_CIDRS: "none",
      ACCESS_TOKEN_SIGNING_KEY: "ERERERERERERERERERERERERERERERERERERERERERE=",
      OAUTH_STATE_KEY: "IiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiI=",
      EMAIL_PAYLOAD_KEY: "MzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzM=",
      GOOGLE_CLIENT_ID: "google-client-id-not-real",
      GOOGLE_CLIENT_SECRET: "google-secret-not-real",
      GOOGLE_REDIRECT_URI: "http://localhost:3000/api/v1/auth/google/callback",
      SHUTDOWN_GRACE_MS: "5000",
    };
    const merged: Record<string, string | undefined> = { ...defaults, ...overrides };
    // An unset variable is left out entirely, as opposed to set to an empty string.
    const env = Object.fromEntries(
      Object.entries(merged).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
    const main = new RunningMain(join(buildDir, "main.js"), env);
    running = main;
    return { main, port };
  }

  beforeAll(async () => {
    const parent = join(APP_ROOT, "node_modules", ".cache");
    await mkdir(parent, { recursive: true });
    buildDir = await mkdtemp(join(parent, "main-e2e-"));
    await execFileAsync(
      process.execPath,
      [TSC_CLI, "-p", "tsconfig.build.json", "--outDir", buildDir],
      { cwd: APP_ROOT },
    );
  });

  afterEach(() => {
    running?.kill();
    running = undefined;
  });

  afterAll(async () => {
    await rm(buildDir, { recursive: true, force: true });
  });

  it("startup fails when DATABASE_URL is missing, naming the variable but no value", async () => {
    const { main } = await startMain({ DATABASE_URL: undefined });

    const exit = await main.waitForExit(15_000);

    expect(exit.code).toBe(1);
    expect(main.output()).toContain("DATABASE_URL");
    // Security: a config error names variables and rules, never values.
    expect(main.output()).not.toContain("http://localhost:5173");
    // packages/logger writes pino's numeric levels: 50 is error, 60 is fatal.
    expect(main.logEntries().some((e) => typeof e["level"] === "number" && e["level"] >= 50)).toBe(
      true,
    );
  });

  it("startup is refused for a superuser login, exit 1", async () => {
    const { main } = await startMain({ DATABASE_URL: adminUrl });

    const exit = await main.waitForExit(30_000);

    expect(exit.code).toBe(1);
    expect(main.output()).toContain("Database role check failed");
    expect(main.output()).toContain("superuser");
    expect(main.output()).not.toContain(passwordOf(adminUrl));
  });

  it("the startup log line shows [redacted] for secrets", async () => {
    const { main, port } = await startMain({});

    await main.waitUntil(
      () => main.logEntries().some((e) => e["msg"] === "control-plane starting"),
      30_000,
    );

    const line = main.logEntries().find((e) => e["msg"] === "control-plane starting");
    const config = line?.["config"] as Record<string, unknown> | undefined;
    expect(config?.["DATABASE_URL"]).toBe("[redacted]");
    // Plain settings are still shown, so the line is useful to an operator.
    expect(config?.["PORT"]).toBe(port);
    expect(main.output()).not.toContain(passwordOf(appUrl));
  });

  it("exits 1 promptly when the port is already taken", async () => {
    const busy = createServer();
    await new Promise<void>((resolve) => busy.listen(0, "127.0.0.1", resolve));
    const address = busy.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    try {
      const { main } = await startMain({ PORT: String(port) });

      // The database pool is already open from the startup role check; without closing the
      // app it would keep the process alive until pg's idle timeout.
      const exit = await main.waitForExit(5_000);

      expect(exit.code).toBe(1);
      expect(main.output()).toContain("EADDRINUSE");
    } finally {
      await new Promise<void>((resolve) => {
        busy.close(() => {
          resolve();
        });
      });
    }
  });

  it("serves /healthz and exits 0 on SIGTERM", async () => {
    const { main, port } = await startMain({});
    await main.waitUntil(() => isHealthy(port), 30_000);

    main.signal("SIGTERM");
    const exit = await main.waitForExit(10_000);

    expect(exit.code).toBe(0);
  });

  it("exits 1 when shutdown takes longer than SHUTDOWN_GRACE_MS", async () => {
    const { main, port } = await startMain({ SHUTDOWN_GRACE_MS: "1000" });
    await main.waitUntil(() => isHealthy(port), 30_000);

    // A request whose body never finishes: it stays in flight, so close() keeps waiting.
    const stuck = connect(port, "127.0.0.1");
    stuck.on("error", () => undefined);
    stuck.write(
      "POST /api/v1/anything HTTP/1.1\r\nHost: localhost\r\n" +
        "Content-Type: application/json\r\nContent-Length: 1000\r\n\r\n" +
        '{"partial":',
    );
    await new Promise((resolve) => setTimeout(resolve, 300));

    try {
      main.signal("SIGTERM");
      const exit = await main.waitForExit(8_000);

      expect(exit.code).toBe(1);
      expect(main.output().toLowerCase()).toContain("deadline");
    } finally {
      stuck.destroy();
    }
  });
});
