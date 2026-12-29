import { spawn, type ChildProcess } from "node:child_process";

export const DEFAULT_MIGRATION_TIMEOUT_MS = 120_000;

const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;
const ENV_VAR_NAME = /^[A-Z_][A-Z0-9_]*$/;

export interface ICommandMigrationArgs {
  command: string;
  args: readonly string[];
  cwd: string;
  urlEnvVar?: string;
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}

export function commandMigration(
  args: ICommandMigrationArgs,
): (databaseUrl: string) => Promise<void> {
  const urlEnvVar = args.urlEnvVar ?? "DATABASE_URL";
  const timeoutMs = args.timeoutMs ?? DEFAULT_MIGRATION_TIMEOUT_MS;
  if (!ENV_VAR_NAME.test(urlEnvVar)) {
    throw new Error(
      "commandMigration: urlEnvVar must be upper-case letters, digits and underscores",
    );
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new Error(
      `commandMigration: timeoutMs must be an integer from ${String(MIN_TIMEOUT_MS)} to ${String(MAX_TIMEOUT_MS)}`,
    );
  }

  return (databaseUrl: string) =>
    new Promise<void>((resolve, reject) => {
      const secrets = secretsOf(databaseUrl);
      let output = "";

      const fail = (reason: string): void => {
        reject(
          new Error(`commandMigration: ${args.command} ${reason}\n${redact(output, secrets)}`),
        );
      };

      // Security: no shell and no inherited env, so no injection and no stray DATABASE_URL.
      const child = spawn(args.command, [...args.args], {
        cwd: args.cwd,
        shell: false,
        env: { ...args.env, [urlEnvVar]: databaseUrl },
        stdio: ["ignore", "pipe", "pipe"],
        // Own process group, so a timeout kills the whole tree (pnpm → prisma → schema-engine).
        detached: true,
      });

      let settled = false;
      const settle = (finish: () => void): void => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          finish();
        }
      };

      const timer = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        child.once("exit", () => {
          settle(() => {
            fail(`did not finish within ${String(timeoutMs)} ms and was killed`);
          });
        });
        try {
          killProcessTree(child);
        } catch (error) {
          settle(() => {
            reject(error instanceof Error ? error : new Error(String(error)));
          });
        }
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.on("error", (error) => {
        settle(() => {
          fail(`could not start: ${redact(error.message, secrets)}`);
        });
      });
      child.on("close", (code, signal) => {
        settle(() => {
          if (code === 0) {
            resolve();
          } else {
            fail(`exited with code ${String(code ?? signal)}`);
          }
        });
      });
    });
}

function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined) {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch (error) {
    if (!child.kill("SIGKILL")) {
      throw new Error("commandMigration: could not kill the timed-out command", { cause: error });
    }
  }
}

function secretsOf(databaseUrl: string): string[] {
  const secrets = [databaseUrl];
  const password = URL.canParse(databaseUrl) ? new URL(databaseUrl).password : "";
  if (password !== "") {
    secrets.push(password, decodeURIComponent(password));
  }
  return secrets;
}

function redact(text: string, secrets: readonly string[]): string {
  return secrets.reduce((result, secret) => result.replaceAll(secret, "[redacted]"), text);
}
