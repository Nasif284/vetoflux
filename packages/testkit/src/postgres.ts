import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { randomToken } from "@vetoflux/crypto";

/**
 * The same image as the `postgres` service in docker-compose.yml, pinned by digest, so tests
 * run against exactly the server used in local development. A test checks the two match.
 */
export const POSTGRES_IMAGE =
  "postgres:16.16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d";

const DEFAULT_DATABASE = "test";
const SUPERUSER = "vf_test";

/** A user name and password for `queryAs`. */
export interface PostgresLogin {
  readonly username: string;
  readonly password: string;
}

/** A throwaway Postgres server for one test file. Call `stop()` in `afterAll`. */
export interface StartedPostgres {
  /** `postgresql://user:password@host:port/database`, for the superuser. */
  readonly connectionUri: string;
  readonly host: string;
  /** The port on this machine that Docker maps to the container's 5432. */
  readonly port: number;
  readonly database: string;
  /** The superuser that created the database. */
  readonly username: string;
  /** Random for each container. */
  readonly password: string;
  /**
   * Runs SQL as the superuser with `psql` inside the container and returns its output:
   * tuples only, columns joined by `|`, trimmed. Rejects if `psql` fails.
   */
  query(sql: string): Promise<string>;
  /** Like `query`, but signs in as another login with that login's password. */
  queryAs(login: PostgresLogin, sql: string): Promise<string>;
  stop(): Promise<void>;
}

export async function startPostgres(options: { database?: string } = {}): Promise<StartedPostgres> {
  const database = options.database ?? DEFAULT_DATABASE;
  // Random, not the usual "test": Docker may publish the port on every network interface of
  // this machine, so a well-known password would let anyone on the network sign in.
  const password = randomToken();

  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase(database)
    .withUsername(SUPERUSER)
    .withPassword(password)
    .start();

  const superuser: PostgresLogin = { username: SUPERUSER, password };
  return {
    connectionUri: connectionUri(container, superuser, database),
    host: container.getHost(),
    port: container.getPort(),
    database,
    username: SUPERUSER,
    password,
    query: (sql) => runPsql(container, database, superuser, sql),
    queryAs: (login, sql) => runPsql(container, database, login, sql),
    stop: async () => {
      await container.stop();
    },
  };
}

function connectionUri(
  container: StartedPostgreSqlContainer,
  login: PostgresLogin,
  database: string,
): string {
  const url = new URL(`postgresql://${container.getHost()}`);
  url.port = String(container.getPort());
  // URL encodes the user name and password, so any character is safe in them.
  url.username = login.username;
  url.password = login.password;
  url.pathname = `/${database}`;
  return url.toString();
}

/**
 * Runs one `psql` command inside the container. It connects over TCP to the container's own
 * network address, not 127.0.0.1: the official image trusts loopback connections without a
 * password, so only a network address makes Postgres really check the password.
 */
async function runPsql(
  container: StartedPostgreSqlContainer,
  database: string,
  login: PostgresLogin,
  sql: string,
): Promise<string> {
  const [network] = container.getNetworkNames();
  if (network === undefined) {
    throw new Error("the Postgres container is on no Docker network");
  }

  // An argument list, not a shell command line, so the SQL is never parsed by a shell.
  const result = await container.exec(
    [
      "psql",
      "--no-psqlrc",
      "--host",
      container.getIpAddress(network),
      "--username",
      login.username,
      "--dbname",
      database,
      "--set",
      "ON_ERROR_STOP=1",
      "--tuples-only",
      "--no-align",
      "--command",
      sql,
    ],
    // The password goes in the environment, not the command line, so it is not shown in `ps`.
    { env: { PGPASSWORD: login.password } },
  );

  if (result.exitCode !== 0) {
    throw new Error(`psql failed (exit ${String(result.exitCode)}): ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}
