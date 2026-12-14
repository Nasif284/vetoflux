import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";

export type TransactionClient = Prisma.TransactionClient;

/** Runs `work` in one transaction where row-level security sees `app.user_id`. */
export function withUser<T>(
  prisma: PrismaClient,
  userId: string,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // Security: `true` makes it transaction-local, so it never leaks across pooled connections.
    await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return work(tx);
  });
}

/** Shows the sign-up request with this token hash for the rest of `tx`; call it first. */
export async function setSignupTokenHash(
  tx: TransactionClient,
  tokenHash: Uint8Array,
): Promise<void> {
  // Security: transaction-local like app.user_id; the hash is hex text and a bound parameter.
  const hex = Buffer.from(tokenHash).toString("hex");
  await tx.$queryRaw`SELECT set_config('app.signup_token_hash', ${hex}, true)`;
}

/** Shows the invite with this token hash and allows joining as it allows, for the rest of `tx`. */
export async function setInviteTokenHash(
  tx: TransactionClient,
  tokenHash: Uint8Array,
): Promise<void> {
  // Security: transaction-local like app.user_id; the hash is hex text and a bound parameter.
  const hex = Buffer.from(tokenHash).toString("hex");
  await tx.$queryRaw`SELECT set_config('app.invite_token_hash', ${hex}, true)`;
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
