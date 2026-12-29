import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type { IInviterRepository } from "../../application/ports/repositories/inviter.repository.port.ts";

// Reads through workspaces_held_invite_inviter_name, keyed on the transaction's held token only.
export class PrismaInviterRepository implements IInviterRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async displayNameOfHeldInvite(): Promise<string | null> {
    const rows = await this.#tx.$queryRaw<{ name: string | null }[]>`
      SELECT workspaces_held_invite_inviter_name() AS name`;
    return rows[0]?.name ?? null;
  }
}
