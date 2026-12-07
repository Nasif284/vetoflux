import { DomainError } from "@vetoflux/errors";
import type { User as UserRow } from "../../../../generated/prisma/client.ts";
import type { UserStore } from "../../application/ports/user-store.ts";
import { DisplayName } from "../../domain/display-name.ts";
import { Email } from "../../domain/email.ts";
import { User } from "../../domain/user.ts";
import type { UnitOfWorkScope } from "./unit-of-work-scope.ts";

/** Users in Postgres, through the s4_app login under row-level security. */
export class PrismaUserStore implements UserStore {
  readonly #scope: UnitOfWorkScope;

  constructor(scope: UnitOfWorkScope) {
    this.#scope = scope;
  }

  /**
   * Sign-in runs before the user is known, when RLS shows no rows. The SECURITY DEFINER
   * function finds the ID by email (case-insensitive, citext); then the context is set to that
   * user and the row is read under RLS like any other.
   */
  async findForLogin(email: Email): Promise<User | null> {
    const found = await this.#scope.tx.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM auth_find_user_for_login(${email.value})`;
    const userId = found[0]?.user_id;
    if (userId === undefined) {
      return null;
    }
    await this.#scope.actAs(userId);
    return this.findById(userId);
  }

  async findById(id: string): Promise<User | null> {
    const tx = this.#scope.tx;
    // Lock the row until the transaction ends, so two sign-ins for one account run one after
    // the other and no failed attempt is lost from the lockout count.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) {
      return null; // no such user, or not the user this unit of work acts as (RLS)
    }
    const row = await tx.user.findUnique({
      where: { id },
      include: { _count: { select: { externalLogins: true } } },
    });
    return row === null ? null : toUser(row, row._count.externalLogins > 0);
  }

  async insert(user: User): Promise<void> {
    await this.#scope.actAs(user.id);
    // ON CONFLICT (email) DO NOTHING: a taken email inserts no row, and we report that as a
    // conflict. Only the email's unique index is named, so a duplicate id (a bug) still fails
    // loudly. The check sees every user's email, although RLS hides their rows.
    const inserted = await this.#scope.tx.$executeRaw`
      INSERT INTO users (
        id, email, display_name, password_hash, security_stamp, email_verified_at,
        failed_login_count, locked_until, last_login_at, created_at, updated_at, version
      ) VALUES (
        ${user.id}::uuid, ${user.email.value}, ${user.displayName.value}, ${user.passwordHash},
        ${user.securityStamp}, ${user.emailVerifiedAt}, ${user.failedLoginCount},
        ${user.lockedUntil}, ${user.lastLoginAt}, ${user.createdAt}, ${user.updatedAt},
        ${user.version}
      )
      ON CONFLICT (email) DO NOTHING`;
    if (inserted === 0) {
      throw new DomainError("VF_CONFLICT", "email is taken");
    }
  }

  async update(user: User): Promise<void> {
    // Optimistic locking: the WHERE matches only the version this request read. If another
    // request saved first, no row matches, and we refuse rather than overwrite its change
    // (it may have locked the account).
    const { count } = await this.#scope.tx.user.updateMany({
      where: { id: user.id, version: user.version },
      data: {
        email: user.email.value,
        displayName: user.displayName.value,
        passwordHash: user.passwordHash,
        securityStamp: user.securityStamp,
        emailVerifiedAt: user.emailVerifiedAt,
        failedLoginCount: user.failedLoginCount,
        lockedUntil: user.lockedUntil,
        lastLoginAt: user.lastLoginAt,
        updatedAt: user.updatedAt,
        version: { increment: 1 },
      },
    });
    if (count === 0) {
      throw new DomainError("VF_CONFLICT", "user was changed by another request");
    }
  }
}

/**
 * Rebuilds the entity. A stored value that fails validation is corrupt data, not bad input,
 * so it is reported as internal (500), never as a 400 that blames the caller.
 */
function toUser(row: UserRow, hasExternalLogin: boolean): User {
  try {
    return User.restore({
      id: row.id,
      email: Email.create(row.email),
      displayName: DisplayName.create(row.displayName),
      passwordHash: row.passwordHash,
      hasExternalLogin,
      emailVerifiedAt: row.emailVerifiedAt,
      securityStamp: row.securityStamp,
      failedLoginCount: row.failedLoginCount,
      lockedUntil: row.lockedUntil,
      lastLoginAt: row.lastLoginAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      version: row.version,
    });
  } catch (error) {
    throw new DomainError("VF_INTERNAL_ERROR", "stored user row is invalid", { cause: error });
  }
}
