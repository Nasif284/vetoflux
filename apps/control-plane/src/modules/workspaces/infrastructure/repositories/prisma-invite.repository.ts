import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { isUniqueViolationOf } from "../../../../shared/infrastructure/prisma/prisma-unique-violation.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IInviteRepository,
  IInvitesPage,
} from "../../application/ports/repositories/invite.repository.port.ts";
import type { Invite } from "../../domain/entities/invite.entity.ts";
import { InviteId } from "../../domain/value-objects/invite-id.value-object.ts";
import type { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { InviteMapper } from "./mappers/invite.mapper.ts";
import { WorkspacesErrors } from "../../domain/errors/workspaces.errors.ts";

const OPEN_INVITE_UNIQUE_INDEX = "uq_invites__workspace_id__email__open";

export class PrismaInviteRepository implements IInviteRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async add(invite: Invite): Promise<void> {
    try {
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
    const row = await this.#tx.invite.findUnique({ where: { tokenHash: new Uint8Array(hash) } });
    return row === null ? null : InviteMapper.toDomain(row);
  }

  async findByHash(tokenHash: TokenHash): Promise<Invite | null> {
    const row = await this.#tx.invite.findUnique({
      where: { tokenHash: new Uint8Array(tokenHash.toBytes()) },
    });
    return row === null ? null : InviteMapper.toDomain(row);
  }

  async save(invite: Invite): Promise<void> {
    const result = await this.#tx.invite.updateMany({
      where: { id: invite.id.value },
      data: { acceptedAt: invite.acceptedAt, acceptedBy: invite.acceptedBy?.value ?? null },
    });
    if (result.count === 0) {
      throw new Error("Invite to save was not found.");
    }
  }

  async listOpen(workspaceId: WorkspaceId, pagination: Pagination): Promise<IInvitesPage> {
    const where = { workspaceId: workspaceId.value, acceptedAt: null };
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
    const rows = await this.#tx.$queryRaw<{ id: string }[]>`
      DELETE FROM invites
      WHERE workspace_id = ${workspaceId.value}::uuid
        AND created_by = ${createdBy.value}::uuid
        AND accepted_at IS NULL
      RETURNING id::text AS "id"`;
    return rows.map((row) => InviteId.create(row.id));
  }
}
