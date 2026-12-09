import type {
  Prisma,
  RefreshToken as RefreshTokenRow,
} from "../../../../../generated/prisma/client.ts";
import { RefreshToken } from "../../../domain/entities/refresh-token.entity.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export const RefreshTokenMapper = {
  toDomain(row: RefreshTokenRow): RefreshToken {
    try {
      return RefreshToken.restore({
        id: row.id,
        userId: UserId.create(row.userId),
        tokenHash: TokenHash.create(row.tokenHash),
        familyId: row.familyId,
        familyExpiresAt: row.familyExpiresAt,
        expiresAt: row.expiresAt,
        replacedById: row.replacedById,
        revokedAt: row.revokedAt,
        ip: row.ip,
        userAgent: row.userAgent,
        createdAt: row.createdAt,
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault (500), not bad client input.
      throw new Error("A stored refresh token row is not valid.", { cause: error });
    }
  },

  toCreateData(token: RefreshToken): Prisma.RefreshTokenUncheckedCreateInput {
    return {
      id: token.id,
      userId: token.userId.value,
      // Prisma wants a Uint8Array over a plain ArrayBuffer; the copy gives exactly that.
      tokenHash: new Uint8Array(token.tokenHash.toBytes()),
      familyId: token.familyId,
      familyExpiresAt: token.familyExpiresAt,
      expiresAt: token.expiresAt,
      replacedById: token.replacedById,
      revokedAt: token.revokedAt,
      ip: token.ip,
      userAgent: token.userAgent,
      createdAt: token.createdAt,
    };
  },
};
