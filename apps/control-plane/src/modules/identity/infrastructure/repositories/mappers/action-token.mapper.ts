import type { UserActionToken as ActionTokenRow } from "../../../../../generated/prisma/client.ts";
import { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface ActionTokenInsertRow {
  id: string;
  userId: string;
  purpose: string;
  tokenHash: Uint8Array;
  expiresAt: Date;
  requestedIp: string | null;
}

export const ActionTokenMapper = {
  toDomain(row: ActionTokenRow): ActionToken {
    try {
      return ActionToken.restore({
        id: row.id,
        userId: UserId.create(row.userId),
        purpose: ActionTokenPurpose.create(row.purpose),
        tokenHash: TokenHash.create(row.tokenHash),
        expiresAt: row.expiresAt,
        usedAt: row.usedAt,
        requestedIp: row.requestedIp,
        createdAt: row.createdAt,
      });
    } catch (error) {
      throw new Error("A stored action token row is not valid.", { cause: error });
    }
  },

  // s4_app may insert only these columns: the database sets created_at, and a new token is unused.
  toInsertRow(token: ActionToken): ActionTokenInsertRow {
    return {
      id: token.id,
      userId: token.userId.value,
      purpose: token.purpose.value,
      tokenHash: new Uint8Array(token.tokenHash.toBytes()),
      expiresAt: token.expiresAt,
      requestedIp: token.requestedIp,
    };
  },
};
