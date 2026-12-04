import { DomainError } from "@vetoflux/errors";
import type {
  NewRefreshToken,
  RefreshTokenStore,
} from "../../application/ports/refresh-token-store.ts";
import type { RefreshTokenRecord } from "../../domain/refresh-token.ts";
import type { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/** Refresh tokens in Postgres, through the s4_app login under row-level security. */
export class PrismaRefreshTokenStore implements RefreshTokenStore {
  readonly #scope: UnitOfWorkScope;

  constructor(scope: UnitOfWorkScope) {
    this.#scope = scope;
  }

  async findByHashForUpdate(tokenHash: Uint8Array): Promise<RefreshTokenRecord | null> {
    const tx = this.#scope.tx;
    // Refresh runs before the user is known. The SECURITY DEFINER function returns only the
    // token's ID and its owner; the context is then set to that owner (refused if this unit of
    // work already acts as someone else), and the row is read under RLS.
    const found = await tx.$queryRaw<{ token_id: string; user_id: string }[]>`
      SELECT token_id, user_id FROM auth_find_refresh_token(${tokenHash})`;
    const match = found[0];
    if (match === undefined) {
      return null;
    }
    await this.#scope.actAs(match.user_id);

    // FOR UPDATE: a second refresh with the same token waits here until this transaction ends,
    // and then reads the row as this one left it (already rotated). So only one can rotate.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM refresh_tokens WHERE id = ${match.token_id}::uuid FOR UPDATE`;
    if (locked.length === 0) {
      return null;
    }
    const row = await tx.refreshToken.findUnique({ where: { id: match.token_id } });
    if (row === null) {
      return null;
    }
    return {
      id: row.id,
      userId: row.userId,
      familyId: row.familyId,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      replacedById: row.replacedById,
    };
  }

  async insert(token: NewRefreshToken): Promise<void> {
    // No context change here: RLS (WITH CHECK) refuses a token for anyone but the user this
    // unit of work acts as.
    await this.#scope.tx.refreshToken.create({
      data: {
        id: token.id,
        userId: token.userId,
        // A copy: Prisma's Bytes type needs a Uint8Array over a plain ArrayBuffer.
        tokenHash: new Uint8Array(token.tokenHash),
        familyId: token.familyId,
        expiresAt: token.expiresAt,
        ip: token.ip,
        userAgent: token.userAgent,
        createdAt: token.createdAt,
      },
    });
  }

  async markReplaced(id: string, replacedById: string): Promise<void> {
    const { count } = await this.#scope.tx.refreshToken.updateMany({
      where: { id },
      data: { replacedById },
    });
    if (count === 0) {
      throw new DomainError("VF_INTERNAL_ERROR", "refresh token to mark as replaced was not found");
    }
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    // Only tokens not yet revoked, so running it again keeps the first revoke time.
    await this.#scope.tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
