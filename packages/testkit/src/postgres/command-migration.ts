import { spawn, type ChildProcess } from "node:child_process";

/** Default for `timeoutMs`; allowed 1 s to 600 s. */
export const DEFAULT_MIGRATION_TIMEOUT_MS = 120_000;

const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 600_000;
const ENV_VAR_NAME = /^[A-Z_][A-Z0-9_]*$/;

export interface CommandMigrationArgs {
  command: string;
  args: readonly string[];
  cwd: string;
  /** The variable that carries the database URL. Default "DATABASE_URL". */
  urlEnvVar?: string;
  /** The only other variables the child sees, PATH included. */
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}

/**
 * A `migrate.run` callback that runs a command (for example `prisma migrate deploy`) with the
 * database URL in one environment variable.
 */
export function commandMigration(
  args: CommandMigrationArgs,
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

      // Security: no shell, so `;` or `$(…)` in an argument stays literal. The parent environment
      // is not inherited, so a DATABASE_URL in the developer's shell can never reach the
      // migration; the container URL is set last so `env` cannot override it.
      const child = spawn(args.command, [...args.args], {
        cwd: args.cwd,
        shell: false,
        env: { ...args.env, [urlEnvVar]: databaseUrl },
        stdio: ["ignore", "pipe", "pipe"],
        // Its own process group, so a timeout can kill the whole tree (pnpm → prisma →
        // schema-engine), not only the direct child.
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
        // Grandchildren may hold the pipes open; stop reading so the call returns now.
        child.stdout.destroy();
        child.stderr.destroy();
        // Settle on the child's "exit", which does not wait for the pipes to close.
        child.once("exit", () => {
          settle(() => {
            fail(`did not finish within ${String(timeoutMs)} ms and was killed`);
          });
        });
        try {
          killProcessTree(child);
        } catch (error) {
          // Never leave the call hanging, even if the kill itself failed.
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

/** SIGKILL to the child's whole process group (negative pid), falling back to the child. */
function killProcessTree(child: ChildProcess): void {
  if (child.pid === undefined) {
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch (error) {
    // The group is already gone, or the platform has no process groups: kill the child itself.
    if (!child.kill("SIGKILL")) {
      throw new Error("commandMigration: could not kill the timed-out command", { cause: error });
    }
  }
}

/** The full URL and its password, in the forms a tool might print them. */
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
