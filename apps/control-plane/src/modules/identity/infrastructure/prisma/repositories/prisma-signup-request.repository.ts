import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type { SignupRequestRepository } from "../../../application/ports/repositories/signup-request.repository.port.ts";
import type { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../domain/value-objects/token-hash.value-object.ts";
import { SignupRequestMapper } from "../mappers/signup-request.mapper.ts";

interface CountRow {
  n: number;
}

/**
 * Works inside one transaction. Row-level security shows it only the request whose hash is in
 * `app.signup_token_hash`; inserts need no setting.
 */
export class PrismaSignupRequestRepository implements SignupRequestRepository {
  readonly #tx: TransactionClient;

  constructor(tx: TransactionClient) {
    this.#tx = tx;
  }

  async add(request: SignupRequest): Promise<void> {
    // createMany, not create: create reads the row back (INSERT … RETURNING), and at start no
    // token hash is set, so row-level security would hide the new row and Postgres would refuse.
    await this.#tx.signupRequest.createMany({ data: [SignupRequestMapper.toCreateData(request)] });
  }

  async findByHash(hash: TokenHash): Promise<SignupRequest | null> {
    const row = await this.#tx.signupRequest.findUnique({
      where: { tokenHash: new Uint8Array(hash.toBytes()) },
    });
    return row === null ? null : SignupRequestMapper.toDomain(row);
  }

  async findByHashForUpdate(hash: TokenHash): Promise<SignupRequest | null> {
    // Security: the lock makes a second use of the same link wait, then see it as used.
    // Prisma has no FOR UPDATE, so lock first, then read in the same transaction.
    const locked = await this.#tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM signup_requests WHERE token_hash = ${hash.toBytes()}::bytea FOR UPDATE`;
    const id = locked[0]?.id;
    if (id === undefined) {
      return null;
    }
    const row = await this.#tx.signupRequest.findUnique({ where: { id } });
    return row === null ? null : SignupRequestMapper.toDomain(row);
  }

  async save(request: SignupRequest): Promise<void> {
    // Only used_at: s4_app has no UPDATE right on any other column.
    const result = await this.#tx.signupRequest.updateMany({
      where: { id: request.id },
      data: { usedAt: request.usedAt },
    });
    if (result.count === 0) {
      // The use case loaded this request in the same transaction, so a missing row is a bug.
      throw new Error("Signup request to save was not found.");
    }
  }

  async countCreatedSince(email: EmailAddress, since: Date): Promise<number> {
    // The function also takes the per-email advisory lock until this transaction ends.
    const rows = await this.#tx.$queryRaw<CountRow[]>`
      SELECT identity_count_signup_requests(${email.value}::citext, ${since}::timestamptz) AS n`;
    const n = rows[0]?.n;
    if (n === undefined) {
      throw new Error("identity_count_signup_requests returned no row.");
    }
    return n;
  }
}
