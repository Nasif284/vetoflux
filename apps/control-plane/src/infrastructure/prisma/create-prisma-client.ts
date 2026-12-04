import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";

/**
 * The S4 database client. Prisma 7 talks to Postgres through the `pg` driver adapter.
 *
 * `databaseUrl` must be the s4_app login, never s4_migrator: s4_app owns no table, so
 * row-level security always applies to it (spec s4-sign-in §4.8). It holds a password, so it
 * comes from config as a secret and is never logged.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}
