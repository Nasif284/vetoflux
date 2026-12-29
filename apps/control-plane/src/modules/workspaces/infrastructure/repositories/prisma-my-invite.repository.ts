import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IMyInvite,
  IMyInviteRepository,
  IMyInvitesPage,
} from "../../application/ports/repositories/my-invite.repository.port.ts";
import { InviteId } from "../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../domain/value-objects/invite-role.value-object.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";

interface IMyInviteRow {
  inviteId: string;
  workspaceName: string;
  inviterDisplayName: string | null;
  role: string;
  expiresAt: Date;
}

function toMyInvite(row: IMyInviteRow): IMyInvite {
  try {
    return {
      inviteId: InviteId.create(row.inviteId),
      workspaceName: row.workspaceName,
      inviterDisplayName: row.inviterDisplayName,
      role: InviteRole.create(row.role),
      expiresAt: row.expiresAt,
    };
  } catch (error) {
    throw new Error("A stored invite is not valid.", { cause: error });
  }
}

// Both functions raise without app.user_id, so a missing context fails instead of listing nothing.
export class PrismaMyInviteRepository implements IMyInviteRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async list(pagination: Pagination): Promise<IMyInvitesPage> {
    const rows = await this.#tx.$queryRaw<IMyInviteRow[]>`
      SELECT invite_id::text AS "inviteId", workspace_name AS "workspaceName",
             inviter_display_name AS "inviterDisplayName", role, expires_at AS "expiresAt"
      FROM workspaces_my_open_invites()
      ORDER BY invite_id
      LIMIT ${pagination.limit} OFFSET ${pagination.offset}`;
    const counts = await this.#tx.$queryRaw<{ total: bigint }[]>`
      SELECT count(*) AS total FROM workspaces_my_open_invites()`;
    return { items: rows.map(toMyInvite), totalItems: Number(counts[0]?.total ?? 0n) };
  }

  async tokenHashFor(inviteId: InviteId): Promise<TokenHash | null> {
    const rows = await this.#tx.$queryRaw<{ hash: Uint8Array | null }[]>`
      SELECT workspaces_my_invite_token_hash(${inviteId.value}::uuid) AS hash`;
    const hash = rows[0]?.hash ?? null;
    return hash === null ? null : TokenHash.create(new Uint8Array(hash));
  }
}
