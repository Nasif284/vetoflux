import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";

const SERVICE_DIR = join(import.meta.dirname, "../../../../policy-engine");
const PYTHON = join(SERVICE_DIR, ".venv/bin/python");
const START_TIMEOUT_MS = 30_000;
const WORKERS = 1;

export interface IPolicyEngineProcess {
  readonly address: string;
  /** Everything written to stdout and stderr so far. */
  output(): string;
  /** Kills the whole process group and waits for the exit. */
  stop(): Promise<void>;
}

/** Starts the real S2 on a free loopback port and waits until it serves. */
export async function startPolicyEngine(): Promise<IPolicyEngineProcess> {
  if (!existsSync(PYTHON)) {
    throw new Error(
      "S2 is not set up: run `pnpm --filter @vetoflux/proto generate:python`, " +
        "then `uv sync` in apps/policy-engine",
    );
  }
  const port = await freePort();
  const child = spawn(PYTHON, ["-m", "policy_engine.main"], {
    cwd: SERVICE_DIR,
    // Only what is set here, so a variable of the developer's shell cannot change a test.
    env: {
      PATH: process.env["PATH"],
      HOST: "127.0.0.1",
      PORT: String(port),
      LOG_LEVEL: "debug",
      WORKER_PROCESSES: String(WORKERS),
    },
    // Its own process group, so that the workers can be killed with the parent.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      resolve();
    });
    child.once("error", (error) => {
      stderr += error.message;
      resolve();
    });
  });
  const engine: IPolicyEngineProcess = {
    address: `127.0.0.1:${String(port)}`,
    output: () => stdout + stderr,
    async stop() {
      killGroup(child);
      await closed;
    },
  };
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (readyWorkers(stdout) < WORKERS) {
    if (child.exitCode !== null || child.signalCode !== null || Date.now() > deadline) {
      await engine.stop();
      throw new Error(`S2 did not start:\n${engine.output()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return engine;
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function killGroup({ pid }: ChildProcess): void {
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    // The group is already gone.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

function readyWorkers(stdout: string): number {
  // The last piece is empty, or a line that is still being written.
  const lines = stdout.split("\n").slice(0, -1);
  return lines.filter((line) => (JSON.parse(line) as { msg?: string }).msg === "worker_ready")
    .length;
}
