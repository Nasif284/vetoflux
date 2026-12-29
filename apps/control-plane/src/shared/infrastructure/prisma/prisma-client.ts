import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../generated/prisma/client.ts";

const CONNECT_TIMEOUT_MS = 3_000;

export interface IPrismaClientOptions {
  maxConnections?: number;
  /** How long to wait for one answer; without it a silent connection is waited for forever. */
  queryTimeoutMs?: number;
  /** Postgres ends a transaction that sends nothing for this long, and frees its locks. */
  idleInTransactionTimeoutMs?: number;
  /** A pooled connection is replaced after this time, so a dead one does not stay. */
  maxConnectionAgeSeconds?: number;
}

export function createPrismaClient(
  databaseUrl: string,
  options: IPrismaClientOptions = {},
): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: options.maxConnections,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: options.queryTimeoutMs,
    idle_in_transaction_session_timeout: options.idleInTransactionTimeoutMs,
    maxLifetimeSeconds: options.maxConnectionAgeSeconds,
  });
  return new PrismaClient({ adapter });
}
