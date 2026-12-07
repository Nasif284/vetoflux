import { DomainError } from "@vetoflux/errors";
import type { UserActionToken as ActionTokenRow } from "../../../../generated/prisma/client.ts";
import type { ActionTokenStore } from "../../application/ports/action-token-store.ts";
import { ActionToken, type ActionTokenPurpose } from "../../domain/action-token.ts";
import type { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/** One-time emailed tokens in Postgres, through the s4_app login under row-level security. */
export class PrismaActionTokenStore implements ActionTokenStore {
  readonly #scope: UnitOfWorkScope;

  constructor(scope: UnitOfWorkScope) {
    this.#scope = scope;
  }

  async insert(token: ActionToken): Promise<void> {
    await this.#scope.tx.userActionToken.create({
      data: {
        id: token.id,
        userId: token.userId,
        purpose: token.purpose,
        // A copy: Prisma's Bytes type needs a Uint8Array over a plain ArrayBuffer.
        tokenHash: new Uint8Array(token.tokenHash),
        expiresAt: token.expiresAt,
        usedAt: token.usedAt,
        createdAt: token.createdAt,
      },
    });
  }

  async invalidateOpen(userId: string, purpose: ActionTokenPurpose, now: Date): Promise<void> {
    await this.#scope.tx.userActionToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: now },
    });
  }

  async findByHash(
    tokenHash: Uint8Array,
    purpose: ActionTokenPurpose,
  ): Promise<ActionToken | null> {
    const tx = this.#scope.tx;
    // Verifying an email needs no sign-in, so this runs before the user is known. The
    // SECURITY DEFINER function matches hash AND purpose, so a token made for one purpose can
    // never be spent on another.
    const found = await tx.$queryRaw<{ token_id: string; user_id: string }[]>`
      SELECT token_id, user_id FROM auth_find_action_token(${tokenHash}, ${purpose})`;
    const match = found[0];
    if (match === undefined) {
      return null;
    }
    await this.#scope.actAs(match.user_id);
    const row = await tx.userActionToken.findUnique({ where: { id: match.token_id } });
    return row === null ? null : toActionToken(row);
  }

  async markUsed(token: ActionToken): Promise<void> {
    const usedAt = token.usedAt;
    if (usedAt === null) {
      throw new DomainError(
        "VF_INTERNAL_ERROR",
        "markUsed needs a token the caller has marked used",
      );
    }
    // "WHERE used_at IS NULL": of two requests racing to use one token, only the first
    // updates a row. The second updates none and is refused, so a token works once.
    const { count } = await this.#scope.tx.userActionToken.updateMany({
      where: { id: token.id, usedAt: null },
      data: { usedAt },
    });
    if (count === 0) {
      throw new DomainError("VF_TOKEN_INVALID", "token is invalid");
    }
  }

  countSince(userId: string, purpose: ActionTokenPurpose, since: Date): Promise<number> {
    return this.#scope.tx.userActionToken.count({
      where: { userId, purpose, createdAt: { gte: since } },
    });
  }
}

function toActionToken(row: ActionTokenRow): ActionToken {
  return ActionToken.restore({
    id: row.id,
    userId: row.userId,
    purpose: toPurpose(row.purpose),
    tokenHash: row.tokenHash,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    createdAt: row.createdAt,
  });
}

/** The column allows purposes this code does not handle yet; such a row is refused. */
function toPurpose(value: string): ActionTokenPurpose {
  if (value !== "email_verify") {
    throw new DomainError("VF_INTERNAL_ERROR", "unknown action token purpose");
  }
  return value;
}
