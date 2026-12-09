import type { Prisma, User as UserRow } from "../../../../../generated/prisma/client.ts";
import { User } from "../../../domain/entities/user.entity.ts";
import { DisplayName } from "../../../domain/value-objects/display-name.value-object.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export const UserMapper = {
  toDomain(row: UserRow): User {
    try {
      return User.restore({
        id: UserId.create(row.id),
        email: EmailAddress.create(row.email),
        displayName: DisplayName.create(row.displayName),
        passwordHash: row.passwordHash === null ? null : PasswordHash.create(row.passwordHash),
        securityStamp: row.securityStamp,
        emailVerifiedAt: row.emailVerifiedAt,
        failedLoginCount: row.failedLoginCount,
        lockedUntil: row.lockedUntil,
        lastLoginAt: row.lastLoginAt,
        createdAt: row.createdAt,
        version: row.version,
      });
    } catch (error) {
      // A stored row that breaks a domain rule is a server fault, not bad client input: a plain
      // Error becomes a generic 500 instead of the value objects' 400 VF_VALIDATION_FAILED.
      throw new Error("A stored user row is not valid.", { cause: error });
    }
  },

  toCreateData(user: User): Prisma.UserUncheckedCreateInput {
    return {
      id: user.id.value,
      email: user.email.value,
      displayName: user.displayName.value,
      passwordHash: user.passwordHash?.value ?? null,
      securityStamp: user.securityStamp,
      emailVerifiedAt: user.emailVerifiedAt,
      failedLoginCount: user.failedLoginCount,
      lockedUntil: user.lockedUntil,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      version: user.version,
    };
  },

  // id, createdAt and version are left out: they never change, or the repository sets them.
  toUpdateData(user: User): Prisma.UserUncheckedUpdateManyInput {
    return {
      email: user.email.value,
      displayName: user.displayName.value,
      passwordHash: user.passwordHash?.value ?? null,
      securityStamp: user.securityStamp,
      emailVerifiedAt: user.emailVerifiedAt,
      failedLoginCount: user.failedLoginCount,
      lockedUntil: user.lockedUntil,
      lastLoginAt: user.lastLoginAt,
    };
  },
};
