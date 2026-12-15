import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { isUniqueViolationOf } from "../../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  InviteRepository,
  InvitesPage,
} from "../../../application/ports/repositories/invite.repository.port.ts";
import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import type { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { InviteMapper } from "../mappers/invite.mapper.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

const OPEN_INVITE_UNIQUE_INDEX = "uq_invites__workspace_id__email__open";

/** Works in one RLS transaction: a workspace context or a single invite token context. */
export class PrismaInviteRepository implements InviteRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async add(invite: Invite): Promise<void> {
    try {
      // Raw INSERT naming only the columns s4_app may write: the database sets created_at.
      await this.#tx.$executeRaw`
        INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
        VALUES (${invite.id.value}::uuid, ${invite.workspaceId.value}::uuid,
                ${invite.email.value}::citext, ${invite.role.value},
                ${invite.tokenHash.toBytes()}::bytea, ${invite.expiresAt}::timestamptz,
                ${invite.createdBy.value}::uuid)`;
    } catch (error) {
      if (isUniqueViolationOf(error, OPEN_INVITE_UNIQUE_INDEX)) {
        // Security: no `cause`, so the database's message (with the email) is never logged.
        throw WorkspacesErrors.openInviteConflict();
      }
      throw error;
    }
  }

  async findOpenByEmail(workspaceId: WorkspaceId, email: EmailAddress): Promise<Invite | null> {
    // email is citext, so the database compares it ignoring case.
    const row = await this.#tx.invite.findFirst({
      where: { workspaceId: workspaceId.value, email: email.value, acceptedAt: null },
    });
    return row === null ? null : InviteMapper.toDomain(row);
  }

  async findByIdForUpdate(workspaceId: WorkspaceId, inviteId: InviteId): Promise<Invite | null> {
    // Prisma has no FOR UPDATE, so lock, then read.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM invites
      WHERE id = ${inviteId.value}::uuid AND workspace_id = ${workspaceId.value}::uuid
      FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    const row = await this.#tx.invite.findUnique({ where: { id: inviteId.value } });
    return row === null ? null : InviteMapper.toDomain(row);
  }

  async findByHashForUpdate(tokenHash: TokenHash): Promise<Invite | null> {
    const hash = tokenHash.toBytes();
    // Security: FOR UPDATE locks only an open invite, so a second accept waits, then sees it taken.
    await this.#tx.$queryRaw`
      SELECT id FROM invites WHERE token_hash = ${hash}::bytea FOR UPDATE`;
    // The plain read also returns an accepted invite, which the entity refuses; no lock needed.
    const row = await this.#tx.invite.findUnique({ where: { tokenHash: new Uint8Array(hash) } });
    return row === null ? null : InviteMapper.toDomain(row);
  }

  async save(invite: Invite): Promise<void> {
    // Only the two fields that change after insert are written.
    const result = await this.#tx.invite.updateMany({
      where: { id: invite.id.value },
      data: { acceptedAt: invite.acceptedAt, acceptedBy: invite.acceptedBy?.value ?? null },
    });
    if (result.count === 0) {
      // The use case locked this invite in the same transaction, so a missing row is a bug.
      throw new Error("Invite to save was not found.");
    }
  }

  async listOpen(workspaceId: WorkspaceId, pagination: Pagination): Promise<InvitesPage> {
    const where = { workspaceId: workspaceId.value, acceptedAt: null };
    // One after the other: a Prisma interactive transaction runs on a single connection.
    const rows = await this.#tx.invite.findMany({
      where,
      orderBy: { id: "asc" },
      skip: pagination.offset,
      take: pagination.limit,
    });
    const totalItems = await this.#tx.invite.count({ where });
    return { items: rows.map((row) => InviteMapper.toDomain(row)), totalItems };
  }

  async remove(invite: Invite): Promise<void> {
    await this.#tx.invite.deleteMany({
      where: { id: invite.id.value, workspaceId: invite.workspaceId.value },
    });
  }

  async removeOpenCreatedBy(workspaceId: WorkspaceId, createdBy: UserId): Promise<InviteId[]> {
    // One statement, so the returned ids are exactly the deleted rows; accepted rows are kept.
    const rows = await this.#tx.$queryRaw<{ id: string }[]>`
      DELETE FROM invites
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND created_by = ${createdBy.value}::uuid
        AND accepted_at IS NULL
      RETURNING id::text AS "id"`;
    return rows.map((row) => InviteId.create(row.id));
  }
}
