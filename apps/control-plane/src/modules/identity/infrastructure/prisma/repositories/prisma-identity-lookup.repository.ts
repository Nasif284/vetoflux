import type { PrismaClient } from "../../../../../generated/prisma/client.ts";
import type { IdentityLookupRepository } from "../../../application/ports/repositories/identity-lookup.repository.port.ts";
import type { ExternalLoginProvider } from "../../../domain/entities/external-login.entity.ts";
import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../domain/value-objects/user-id.value-object.ts";

interface LookupRow {
  user_id: string | null;
}

/**
 * Runs outside any RLS transaction. Each call goes through a SECURITY DEFINER function of the
 * identity migration, which returns one user ID or null and nothing else.
 */
export class PrismaIdentityLookupRepository implements IdentityLookupRepository {
  readonly #prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.#prisma = prisma;
  }

  async findUserIdByEmail(email: EmailAddress): Promise<UserId | null> {
    return toUserId(
      await this.#prisma.$queryRaw<LookupRow[]>`
        SELECT identity_user_id_by_email(${email.value}::citext) AS user_id`,
    );
  }

  async findUserIdByRefreshTokenHash(hash: TokenHash): Promise<UserId | null> {
    return toUserId(
      await this.#prisma.$queryRaw<LookupRow[]>`
        SELECT identity_user_id_by_refresh_token_hash(${hash.toBytes()}::bytea) AS user_id`,
    );
  }

  async findUserIdByActionTokenHash(hash: TokenHash): Promise<UserId | null> {
    return toUserId(
      await this.#prisma.$queryRaw<LookupRow[]>`
        SELECT identity_user_id_by_action_token_hash(${hash.toBytes()}::bytea) AS user_id`,
    );
  }

  async findUserIdByExternalLogin(
    provider: ExternalLoginProvider,
    providerUserId: string,
  ): Promise<UserId | null> {
    return toUserId(
      await this.#prisma.$queryRaw<LookupRow[]>`
        SELECT identity_user_id_by_external_login(${provider}, ${providerUserId}) AS user_id`,
    );
  }
}

function toUserId(rows: LookupRow[]): UserId | null {
  const userId = rows[0]?.user_id ?? null;
  return userId === null ? null : UserId.create(userId);
}
