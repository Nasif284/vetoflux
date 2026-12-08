import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../generated/prisma/client.ts";

const CONNECT_TIMEOUT_MS = 3_000;

/** A Prisma client over node-postgres, connected as the given login (s4_app when running). */
export function createPrismaClient(
  databaseUrl: string,
  options: { maxConnections?: number } = {},
): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    max: options.maxConnections,
    // A host that drops packets would otherwise hold each connect for the OS TCP timeout
    // (minutes): startup would not reach listen() and readiness probes would pile up.
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  return new PrismaClient({ adapter });
}
