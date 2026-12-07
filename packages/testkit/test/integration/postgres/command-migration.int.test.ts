import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { getContainerRuntimeClient } from "testcontainers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commandMigration } from "../../../src/postgres/command-migration.ts";
import { SESSION_ID, SESSION_LABEL, startPostgres } from "../../../src/postgres/start-postgres.ts";

const FIXTURES = join(import.meta.dirname, "..", "..", "fixtures");
const PASSWORD = "a1".repeat(32);
const FAKE_URL = `postgresql://s4_migrator:${PASSWORD}@127.0.0.1:5432/vf_control`;

/** Runs a fixture script with the node binary that runs the tests; no PATH lookup needed. */
function fixtureMigration(
  script: string,
  options: {
    args?: readonly string[];
    urlEnvVar?: string;
    env?: Readonly<Record<string, string>>;
    timeoutMs?: number;
  } = {},
): (databaseUrl: string) => Promise<void> {
  return commandMigration({
    command: process.execPath,
    args: [join(FIXTURES, script), ...(options.args ?? [])],
    cwd: FIXTURES,
    ...(options.urlEnvVar === undefined ? {} : { urlEnvVar: options.urlEnvVar }),
    ...(options.env === undefined ? {} : { env: options.env }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
}

/** The error, its String() form, its message and every `cause`, as one text to search. */
function textOfError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    parts.push(String(current), current.message);
    current = current.cause;
  }
  if (typeof current === "string") {
    parts.push(current);
  }
  return parts.join("\n");
}

/** Resolves to the error a promise rejects with; fails the test if it resolves. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

/** Runs one query on a fresh connection and always closes it. */
async function query(connectionString: string, sql: string): Promise<Record<string, unknown>[]> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const result = await client.query<Record<string, unknown>>(sql);
    return result.rows;
  } finally {
    await client.end();
  }
}

/** Narrows a query cell to a string, so a wrong type fails the test instead of passing silently. */
function textOf(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("expected a string value");
  }
  return value;
}

/** Counts containers, running or stopped, that testkit labelled as its own. */
async function countTestkitContainers(): Promise<number> {
  const client = await getContainerRuntimeClient();
  const containers = await client.container.dockerode.listContainers({
    all: true,
    filters: { label: [`${SESSION_LABEL}=${SESSION_ID}`] },
  });
  return containers.length;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("commandMigration", () => {
  it("a non-zero exit throws with the exit code and output, password and URL redacted", async () => {
    const run = fixtureMigration("exit-with-url.mjs");

    const error = await rejectionOf(run(FAKE_URL));

    expect(error).toBeInstanceOf(Error);
    const text = textOfError(error);
    expect(text).toContain("exited with code 1");
    expect(text).toContain("got [redacted]");
    expect(text).toContain("stderr [redacted]");
    expect(text).not.toContain(FAKE_URL);
    expect(text).not.toContain(PASSWORD);
  });

  it("redacts the decoded password when the URL has it percent-encoded", async () => {
    const url = "postgresql://s4_migrator:p%40ss%2Fword@127.0.0.1:5432/vf_control";

    const error = await rejectionOf(fixtureMigration("exit-with-url.mjs")(url));

    const text = textOfError(error);
    expect(text).toContain("[redacted]");
    expect(text).not.toContain(url);
    expect(text).not.toContain("p%40ss%2Fword");
    expect(text).not.toContain("p@ss/word");
  });

  it("a missing command throws instead of hanging", async () => {
    const run = commandMigration({
      command: "definitely-not-a-command-vf",
      args: [],
      cwd: FIXTURES,
      env: { PATH: process.env["PATH"] ?? "" },
    });

    const error = await rejectionOf(run(FAKE_URL));

    expect(error).toBeInstanceOf(Error);
    expect(textOfError(error)).not.toContain(PASSWORD);
  });

  describe("timeout", () => {
    let directory: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), "vf-testkit-"));
    });

    afterEach(() => {
      rmSync(directory, { recursive: true, force: true });
    });

    it("a child that passes timeoutMs is killed and the call throws", async () => {
      const pidFile = join(directory, "pid");
      const run = fixtureMigration("sleep.mjs", {
        timeoutMs: 1_000,
        env: { PID_FILE: pidFile },
      });
      const started = Date.now();

      const error = await rejectionOf(run(FAKE_URL));

      expect(error).toBeInstanceOf(Error);
      expect(Date.now() - started).toBeLessThan(10_000);
      const pid = Number(readFileSync(pidFile, "utf8"));
      expect(Number.isInteger(pid)).toBe(true);
      expect(isRunning(pid)).toBe(false);
    });

    it("on timeout the whole process tree is killed and the call does not wait for grandchildren", async () => {
      // Like pnpm → prisma → schema-engine: a grandchild that keeps the output pipes open.
      const pidFile = join(directory, "grandchild-pid");
      const run = fixtureMigration("spawn-grandchild.mjs", {
        timeoutMs: 1_000,
        env: { GRANDCHILD_PID_FILE: pidFile },
      });
      const started = Date.now();

      const error = await rejectionOf(run(FAKE_URL));

      expect(textOfError(error)).toContain("was killed");
      expect(Date.now() - started).toBeLessThan(5_000);
      const pid = Number(readFileSync(pidFile, "utf8"));
      expect(Number.isInteger(pid)).toBe(true);
      // SIGKILL delivery is asynchronous; give the kernel a moment.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(isRunning(pid)).toBe(false);
    });
  });

  describe("child environment", () => {
    let savedDatabaseUrl: string | undefined;

    beforeEach(() => {
      savedDatabaseUrl = process.env["DATABASE_URL"];
      process.env["DATABASE_URL"] = "postgresql://parent:parent-secret@127.0.0.1:5432/parent_db";
    });

    afterEach(() => {
      if (savedDatabaseUrl === undefined) {
        delete process.env["DATABASE_URL"];
      } else {
        process.env["DATABASE_URL"] = savedDatabaseUrl;
      }
    });

    it("the child does not see a DATABASE_URL from the parent environment", async () => {
      const run = fixtureMigration("print-env.mjs", { urlEnvVar: "MIGRATION_URL" });

      const error = await rejectionOf(run(FAKE_URL));

      const text = textOfError(error);
      expect(text).toContain('"MIGRATION_URL"');
      expect(text).not.toContain('"DATABASE_URL"');
      expect(text).not.toContain("parent-secret");
    });

    it("the child sees only the variables passed in env, not other parent variables", async () => {
      expect(process.env["HOME"]).toBeDefined();
      const run = fixtureMigration("print-env.mjs", { env: { EXTRA_FLAG: "1" } });

      const error = await rejectionOf(run(FAKE_URL));

      const text = textOfError(error);
      expect(text).toContain('"EXTRA_FLAG"');
      expect(text).toContain('"DATABASE_URL"');
      expect(text).not.toContain('"HOME"');
      expect(text).not.toContain('"PATH"');
    });

    it("the container URL wins over the same variable in env", async () => {
      const run = fixtureMigration("exit-with-url.mjs", {
        env: { DATABASE_URL: "postgresql://override.invalid/other" },
      });

      const error = await rejectionOf(run(FAKE_URL));

      const text = textOfError(error);
      expect(text).toContain("got [redacted]");
      expect(text).not.toContain("override.invalid");
    });
  });

  it("an argument containing ; is passed literally (no shell)", async () => {
    const args = ["a; echo injected", "$(echo x)"];
    const run = fixtureMigration("print-args.mjs", { args });

    const error = await rejectionOf(run(FAKE_URL));

    expect(textOfError(error)).toContain(JSON.stringify(args));
  });

  it("resolves when the command exits with 0", async () => {
    const run = commandMigration({
      command: process.execPath,
      args: ["-e", "process.exit(0)"],
      cwd: FIXTURES,
    });

    await expect(run(FAKE_URL)).resolves.toBeUndefined();
  });

  it.each([999, 600_001, 1.5])("rejects timeoutMs %s when called", (timeoutMs) => {
    expect(() =>
      commandMigration({ command: process.execPath, args: [], cwd: FIXTURES, timeoutMs }),
    ).toThrow();
  });

  it.each(["database-url", "", "1_URL", "lower"])(
    "rejects urlEnvVar %j when called",
    (urlEnvVar) => {
      expect(() =>
        commandMigration({ command: process.execPath, args: [], cwd: FIXTURES, urlEnvVar }),
      ).toThrow();
    },
  );
});

describe("startPostgres with migrate", () => {
  it("stops the container when migrate throws, and rethrows the error", async () => {
    const before = await countTestkitContainers();
    const failure = new Error("migration failed on purpose");

    const error = await rejectionOf(
      startPostgres({
        database: "vf_control",
        logins: [{ name: "s4_migrator", kind: "migrator" }],
        migrate: {
          as: "s4_migrator",
          run: () => Promise.reject(failure),
        },
      }),
    );

    expect(error).toBe(failure);
    expect(await countTestkitContainers()).toBe(before);
  });

  it("migrate runs as the migrator: tables it creates are owned by the migrator", async () => {
    const received: string[] = [];
    const postgres = await startPostgres({
      database: "vf_control",
      logins: [
        { name: "s4_migrator", kind: "migrator" },
        { name: "s4_app", kind: "app" },
      ],
      migrate: {
        as: "s4_migrator",
        run: async (databaseUrl) => {
          received.push(databaseUrl);
          await query(databaseUrl, "CREATE TABLE migrated (id int)");
        },
      },
    });
    try {
      const rows = await query(
        postgres.adminUrl,
        "SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'migrated'",
      );

      expect(received).toEqual([postgres.urlFor("s4_migrator")]);
      expect(rows.map((row) => textOf(row["tableowner"]))).toEqual(["s4_migrator"]);
    } finally {
      await postgres.stop();
    }
  });
});
