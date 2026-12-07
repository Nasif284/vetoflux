import { spawn } from "node:child_process";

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
      let timedOut = false;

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
      });

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        fail(`could not start: ${redact(error.message, secrets)}`);
      });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (timedOut) {
          fail(`did not finish within ${String(timeoutMs)} ms and was killed`);
        } else if (code === 0) {
          resolve();
        } else {
          fail(`exited with code ${String(code ?? signal)}`);
        }
      });
    });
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
