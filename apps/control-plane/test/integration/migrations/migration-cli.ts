import { createRequire } from "node:module";
import { join } from "node:path";
import { commandMigration } from "@vetoflux/testkit/postgres";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";

const APP_ROOT = join(import.meta.dirname, "..", "..", "..");
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

/** The same server and login, but another database. */
export function inDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export function prismaCli(databaseUrl: string, ...args: string[]): Promise<void> {
  return commandMigration({
    command: process.execPath,
    args: [PRISMA_CLI, ...args],
    cwd: APP_ROOT,
    env: { PATH: process.env["PATH"] ?? "" },
  })(databaseUrl);
}

export function deploy(migratorUrl: string): Promise<void> {
  return prismaCli(migratorUrl, "migrate", "deploy");
}

/** Runs down.sql and forgets the migration, as its first lines tell a person to do. */
export async function undoMigration(
  migratorUrl: string,
  admin: PrismaClient,
  migration: string,
): Promise<void> {
  const file = `prisma/migrations/${migration}/down.sql`;
  await prismaCli(migratorUrl, "db", "execute", "--file", file);
  await admin.$executeRaw`DELETE FROM _prisma_migrations WHERE migration_name = ${migration}`;
}
