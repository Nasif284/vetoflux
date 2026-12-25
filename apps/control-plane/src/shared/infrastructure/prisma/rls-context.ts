import type { Prisma, PrismaClient } from "../../../generated/prisma/client.ts";

export type TransactionClient = Prisma.TransactionClient;

export function withUser<T>(
  prisma: PrismaClient,
  userId: string,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return work(tx);
  });
}

export async function setSignupTokenHash(
  tx: TransactionClient,
  tokenHash: Uint8Array,
): Promise<void> {
  const hex = Buffer.from(tokenHash).toString("hex");
  await tx.$queryRaw`SELECT set_config('app.signup_token_hash', ${hex}, true)`;
}

export async function setInviteTokenHash(
  tx: TransactionClient,
  tokenHash: Uint8Array,
): Promise<void> {
  const hex = Buffer.from(tokenHash).toString("hex");
  await tx.$queryRaw`SELECT set_config('app.invite_token_hash', ${hex}, true)`;
}

export function withWorkspace<T>(
  prisma: PrismaClient,
  context: { workspaceId: string; userId: string },
  work: (tx: TransactionClient) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.workspace_id', ${context.workspaceId}, true)`;
      await tx.$queryRaw`SELECT set_config('app.user_id', ${context.userId}, true)`;
      return work(tx);
    },
    { timeout: options.timeoutMs },
  );
}

/** For a login whose row-level security needs only the workspace, such as the publisher's. */
export async function setWorkspace(tx: TransactionClient, workspaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.workspace_id', ${workspaceId}, true)`;
}

// Only the invite token holder's view: no app.user_id and no app.workspace_id.
export function withInviteToken<T>(
  prisma: PrismaClient,
  tokenHash: Uint8Array,
  work: (tx: TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await setInviteTokenHash(tx, tokenHash);
    return work(tx);
  });
}
