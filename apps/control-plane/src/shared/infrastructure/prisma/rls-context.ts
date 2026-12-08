import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";

export type TransactionClient = Prisma.TransactionClient;

/** Runs `work` in one transaction where row-level security sees `app.user_id`. */
export function withUser<T>(
  prisma: PrismaClient,
  userId: string,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // Security: `true` makes the setting transaction-local, so it never leaks to the next
    // transaction on the same pooled connection. The value is a bound parameter.
    await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return work(tx);
  });
}

/** Runs `work` in one transaction where row-level security sees the workspace and the user. */
export function withWorkspace<T>(
  prisma: PrismaClient,
  context: { workspaceId: string; userId: string },
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.workspace_id', ${context.workspaceId}, true)`;
    await tx.$queryRaw`SELECT set_config('app.user_id', ${context.userId}, true)`;
    return work(tx);
  });
}
