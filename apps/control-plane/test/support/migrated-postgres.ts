// Shared test helper (no tests in it): a throwaway Postgres with the real S4 migrations applied,
// set up the way production is: s4_migrator owns the tables, s4_app is the login the service uses.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPostgres, type PostgresLogin, type StartedPostgres } from "@vetoflux/testkit";

const execFileAsync = promisify(execFile);

const CONTROL_PLANE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const PRISMA_BIN = fileURLToPath(new URL("../../node_modules/.bin/prisma", import.meta.url));

export interface MigratedPostgres {
  readonly pg: StartedPostgres;
  /** `postgresql://s4_app:...@host:port/database`, for the Prisma client under test. */
  readonly appDatabaseUrl: string;
  readonly appLogin: PostgresLogin;
  stop(): Promise<void>;
}

function newPassword(): string {
  return randomBytes(24).toString("hex");
}

function databaseUrl(pg: StartedPostgres, login: PostgresLogin): string {
  const url = new URL(`postgresql://${pg.host}`);
  url.port = String(pg.port);
  // URL encodes the user name and password, so any character is safe in them.
  url.username = login.username;
  url.password = login.password;
  url.pathname = `/${pg.database}`;
  return url.toString();
}

export async function startMigratedPostgres(): Promise<MigratedPostgres> {
  const pg = await startPostgres();
  try {
    const migratorLogin: PostgresLogin = { username: "s4_migrator", password: newPassword() };
    const appLogin: PostgresLogin = { username: "s4_app", password: newPassword() };

    // Mirrors docker/postgres/init/02-s4-logins.sh. Migrations never create logins.
    await pg.query(`CREATE ROLE s4_migrator LOGIN CREATEDB PASSWORD '${migratorLogin.password}'`);
    await pg.query(
      `CREATE ROLE s4_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${appLogin.password}'`,
    );
    await pg.query(`ALTER DATABASE "${pg.database}" OWNER TO s4_migrator`);

    // An argument list, no shell. If this rejects, nothing else can be tested.
    await execFileAsync(PRISMA_BIN, ["migrate", "deploy"], {
      cwd: CONTROL_PLANE_DIR,
      env: { ...process.env, S4_MIGRATOR_DATABASE_URL: databaseUrl(pg, migratorLogin) },
    });

    return {
      pg,
      appDatabaseUrl: databaseUrl(pg, appLogin),
      appLogin,
      stop: () => pg.stop(),
    };
  } catch (error) {
    await pg.stop();
    throw error;
  }
}
