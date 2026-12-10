import { randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { buildConnectionUrl } from "./connection-url.ts";
import { createLogin } from "./create-login.ts";
import { POSTGRES_IMAGE, RYUK_IMAGE } from "./postgres-image.ts";
import { newRandomPassword } from "./random-password.ts";
import { DATABASES_INIT_FILE } from "./repo-paths.ts";
import {
  DEFAULT_STARTUP_TIMEOUT_MS,
  validateStartPostgresOptions,
  type StartPostgresOptions,
} from "./start-postgres-options.ts";

export const DOCKER_UNAVAILABLE_MESSAGE =
  "Docker is not available: integration tests need a running Docker daemon";

/** Every container testkit starts has the label `vetoflux.testkit=postgres`, for manual clean-up. */
export const CONTAINER_LABEL = "vetoflux.testkit";

/**
 * A second label, `vetoflux.testkit.session=<SESSION_ID>`, unique to this process, so a test can
 * count only its own containers while other packages' tests run in parallel.
 */
export const SESSION_LABEL = "vetoflux.testkit.session";
export const SESSION_ID = randomUUID();

export interface StartedPostgres {
  readonly database: string;
  /** Superuser "postgres", connected to `database`. */
  readonly adminUrl: string;
  /** Login name → URL. Plain data, so Vitest's provide() can carry it. */
  readonly urls: Readonly<Record<string, string>>;
  /** Throws on an unknown login, so an undefined URL never reaches a client. */
  urlFor(login: string): string;
  /** Stops and removes the container. A second call does nothing. */
  stop(): Promise<void>;
}

const SUPERUSER = "postgres";

// What testcontainers 12 throws when no Docker daemon answers on any socket or host it tries.
const NO_RUNTIME_MESSAGE = "Could not find a working container runtime strategy";

/**
 * Starts the pinned Postgres image with the same databases as local dev
 * (docker/postgres/init/01-databases.sql) and a random superuser password.
 */
export async function startPostgres(options: StartPostgresOptions): Promise<StartedPostgres> {
  validateStartPostgresOptions(options);

  // The reaper removes containers (open port, test data) when a run crashes; never run without it.
  if (process.env["TESTCONTAINERS_RYUK_DISABLED"] === "true") {
    throw new Error("startPostgres: TESTCONTAINERS_RYUK_DISABLED is set; the reaper must stay on");
  }

  // Security: testcontainers reads this when it starts its reaper container, which it would
  // otherwise pull by tag (a tag can be re-pushed). Set here so every caller gets the pin.
  process.env.RYUK_CONTAINER_IMAGE = RYUK_IMAGE;

  // Security: Docker publishes the port on every host interface, so the module's default
  // password "test" would let anything on the network in while tests run.
  const superuserPassword = newRandomPassword();
  const container = new PostgreSqlContainer(POSTGRES_IMAGE)
    .withUsername(SUPERUSER)
    .withPassword(superuserPassword)
    .withDatabase(SUPERUSER)
    .withLabels({ [CONTAINER_LABEL]: "postgres", [SESSION_LABEL]: SESSION_ID })
    // Speed only: no disk flushes and data in memory. Safe because the container is thrown
    // away after the run, and no test checks crash durability. Locks, RLS and grants are unchanged.
    .withCommand([
      "postgres",
      "-c",
      "fsync=off",
      "-c",
      "synchronous_commit=off",
      "-c",
      "full_page_writes=off",
    ])
    .withTmpFs({ "/var/lib/postgresql/data": "rw" })
    .withCopyFilesToContainer([
      { source: DATABASES_INIT_FILE, target: "/docker-entrypoint-initdb.d/01-databases.sql" },
    ])
    // Replaces the module's health check, which puts the password in the command line.
    // pg_isready needs no password. Over TCP it only succeeds once the init scripts have run,
    // because the entrypoint's temporary init server does not listen on TCP.
    .withHealthCheck({
      test: [
        "CMD-SHELL",
        `pg_isready --host localhost --username ${SUPERUSER} --dbname ${SUPERUSER}`,
      ],
      interval: 250,
      timeout: 1000,
      retries: 1000,
    })
    .withStartupTimeout(options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS);

  const started = await startContainer(container);
  try {
    const urlFor = (database: string): string =>
      buildConnectionUrl({
        host: started.getHost(),
        port: started.getPort(),
        database,
        user: SUPERUSER,
        password: superuserPassword,
      });

    await assertDatabaseExists(urlFor(SUPERUSER), options.database);

    const adminUrl = urlFor(options.database);
    const urls: Record<string, string> = {};
    for (const login of options.logins) {
      urls[login.name] = await createLogin(adminUrl, { database: options.database, login });
    }

    const handle = createHandle(options.database, adminUrl, urls, started);
    if (options.migrate !== undefined) {
      // validateStartPostgresOptions made sure `as` is a migrator, so the tables it creates
      // are owned by the migrator and never by an app login.
      await options.migrate.run(handle.urlFor(options.migrate.as));
    }
    return handle;
  } catch (error) {
    // Never hand back a half-set-up database. The original error is the one that matters; a
    // failed stop is added to it, never put in its place.
    try {
      await started.stop();
    } catch (stopError) {
      throw new AggregateError(
        [error, stopError],
        "startPostgres failed and the container could not be stopped",
        { cause: stopError },
      );
    }
    throw error;
  }
}

async function startContainer(container: PostgreSqlContainer): Promise<StartedPostgreSqlContainer> {
  try {
    return await container.start();
  } catch (error) {
    // Fail with a clear message instead of skipping: security tests must never be silently skipped.
    if (error instanceof Error && error.message === NO_RUNTIME_MESSAGE) {
      throw new Error(DOCKER_UNAVAILABLE_MESSAGE, { cause: error });
    }
    throw error;
  }
}

async function assertDatabaseExists(superuserUrl: string, database: string): Promise<void> {
  const client = new pg.Client({ connectionString: superuserUrl });
  await client.connect();
  try {
    const result = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    // A typo must never silently use or create another database.
    if (result.rowCount === 0) {
      throw new Error(`startPostgres: database ${database} does not exist after init`);
    }
  } finally {
    await client.end();
  }
}

function createHandle(
  database: string,
  adminUrl: string,
  urls: Readonly<Record<string, string>>,
  container: StartedPostgreSqlContainer,
): StartedPostgres {
  let stopping: Promise<void> | undefined;
  return {
    database,
    adminUrl,
    urls,
    urlFor(login: string): string {
      // Own keys only: "constructor" or "toString" must not find Object's methods.
      const url = Object.hasOwn(urls, login) ? urls[login] : undefined;
      if (url === undefined) {
        throw new Error(`startPostgres: no login named ${login}`);
      }
      return url;
    },
    stop(): Promise<void> {
      // Later calls get the first call's promise, so they also wait until the container is gone.
      stopping ??= container.stop().then(() => undefined);
      return stopping;
    },
  };
}
