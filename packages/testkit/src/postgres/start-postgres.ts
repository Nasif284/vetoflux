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
  type IStartPostgresOptions,
} from "./start-postgres-options.ts";

export const DOCKER_UNAVAILABLE_MESSAGE =
  "Docker is not available: integration tests need a running Docker daemon";

export const CONTAINER_LABEL = "vetoflux.testkit";

export const SESSION_LABEL = "vetoflux.testkit.session";
export const SESSION_ID = randomUUID();

export interface IStartedPostgres {
  readonly database: string;
  readonly adminUrl: string;
  readonly urls: Readonly<Record<string, string>>;
  urlFor(login: string): string;
  stop(): Promise<void>;
}

const SUPERUSER = "postgres";

const NO_RUNTIME_MESSAGE = "Could not find a working container runtime strategy";

export async function startPostgres(options: IStartPostgresOptions): Promise<IStartedPostgres> {
  validateStartPostgresOptions(options);

  if (process.env["TESTCONTAINERS_RYUK_DISABLED"] === "true") {
    throw new Error("startPostgres: TESTCONTAINERS_RYUK_DISABLED is set; the reaper must stay on");
  }

  // Security: pins the reaper image by digest; testcontainers would pull it by tag.
  process.env.RYUK_CONTAINER_IMAGE = RYUK_IMAGE;

  // Security: Docker publishes on every interface, so never the module's default password.
  const superuserPassword = newRandomPassword();
  const container = new PostgreSqlContainer(POSTGRES_IMAGE)
    .withUsername(SUPERUSER)
    .withPassword(superuserPassword)
    .withDatabase(SUPERUSER)
    .withLabels({ [CONTAINER_LABEL]: "postgres", [SESSION_LABEL]: SESSION_ID })
    // Speed only: no fsync, data in memory; the container is thrown away after the run.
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
    // Security: pg_isready keeps the password off the command line; over TCP it waits for init.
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
      await options.migrate.run(handle.urlFor(options.migrate.as));
    }
    return handle;
  } catch (error) {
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
): IStartedPostgres {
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
      stopping ??= container.stop().then(() => undefined);
      return stopping;
    },
  };
}
