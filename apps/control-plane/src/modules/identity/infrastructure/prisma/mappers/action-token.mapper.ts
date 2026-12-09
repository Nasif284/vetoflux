import type {
  Prisma,
  UserActionToken as ActionTokenRow,
} from "../../../../../generated/prisma/client.ts";
import { ActionToken } from "../../../domain/entities/action-token.entity.ts";
import { ActionTokenPurpose } from "../../../domain/value-objects/action-token-purpose.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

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
      // A stored row that breaks a domain rule is a server fault (500), not bad client input.
      throw new Error("A stored action token row is not valid.", { cause: error });
    }
  },

  toCreateData(token: ActionToken): Prisma.UserActionTokenUncheckedCreateInput {
    return {
      id: token.id,
      userId: token.userId.value,
      purpose: token.purpose.value,
      // Prisma wants a Uint8Array over a plain ArrayBuffer; the copy gives exactly that.
      tokenHash: new Uint8Array(token.tokenHash.toBytes()),
      expiresAt: token.expiresAt,
      usedAt: token.usedAt,
      requestedIp: token.requestedIp,
      createdAt: token.createdAt,
    };
  },
};
