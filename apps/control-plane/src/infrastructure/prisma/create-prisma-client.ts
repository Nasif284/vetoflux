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
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl, ...DATABASE_LIMITS }),
  });
}

/**
 * Limits written out, so one slow or stuck request cannot hold the database for everyone
 * (review finding, 5 Dec 2026). Hitting one fails the request with 503, never lets it through.
 */
const DATABASE_LIMITS = {
  /** Connections in the pool. */
  max: 10,
  /** How long to wait for a new connection before giving up. */
  connectionTimeoutMillis: 2_000,
  /** Any one SQL statement. */
  statement_timeout: 5_000,
  /** Waiting for a row lock (FOR UPDATE), e.g. behind a slow transaction on the same row. */
  lock_timeout: 2_000,
  /** A transaction left open with nothing running, e.g. after a crash mid-request. */
  idle_in_transaction_session_timeout: 10_000,
};
