import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IdempotencyKeyClaim,
  IdempotencyKeyClaimInput,
  IdempotencyKeyRepository,
} from "../../../application/ports/repositories/idempotency-key.repository.port.ts";

const KEY_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface PrismaIdempotencyKeySettings {
  /** Makes key row ids (UUIDv7). */
  newId: () => string;
}

interface StoredKeyRow {
  requestHash: Uint8Array;
  result: unknown;
}

/** Works inside one RLS transaction: it sees only the keys of `app.user_id`. */
export class PrismaIdempotencyKeyRepository implements IdempotencyKeyRepository {
  readonly #tx: TransactionClient;
  readonly #settings: PrismaIdempotencyKeySettings;

  constructor(tx: TransactionClient, settings: PrismaIdempotencyKeySettings) {
    this.#tx = tx;
    this.#settings = settings;
  }

  async claim(input: IdempotencyKeyClaimInput): Promise<IdempotencyKeyClaim> {
    const id = this.#settings.newId();
    const expiresAt = new Date(input.now.getTime() + KEY_LIFETIME_MS);
    // A concurrent request with the same key waits here, on the unique index, until the first
    // one commits (then DO NOTHING) or rolls back (then this insert goes ahead).
    const inserted = await this.#tx.$queryRaw<{ id: string }[]>`
      INSERT INTO idempotency_keys (id, user_id, scope, key, request_hash, expires_at)
      VALUES (${id}::uuid, ${input.userId.value}::uuid, ${input.scope}, ${input.key},
              ${input.requestHash}::bytea, ${expiresAt}::timestamptz)
      ON CONFLICT (user_id, scope, key) DO NOTHING
      RETURNING id::text AS id`;
    if (inserted.length > 0) {
      return { status: "new", id };
    }

    const rows = await this.#tx.$queryRaw<StoredKeyRow[]>`
      SELECT request_hash AS "requestHash", result
      FROM idempotency_keys
      WHERE user_id = ${input.userId.value}::uuid AND scope = ${input.scope} AND key = ${input.key}
      FOR UPDATE`;
    const stored = rows[0];
    if (stored === undefined) {
      throw new Error("Idempotency key conflicted but cannot be read.");
    }
    // The hash is of the request body, not a secret, so a plain comparison is fine.
    if (!Buffer.from(stored.requestHash).equals(Buffer.from(input.requestHash))) {
      return { status: "mismatch" };
    }
    if (stored.result === null) {
      // complete() runs in the claiming transaction, so a committed key always has a result.
      throw new Error("Idempotency key was claimed but never completed.");
    }
    return { status: "replay", result: stored.result };
  }

  async complete(id: string, result: object): Promise<void> {
    const json = JSON.stringify(result);
    const updated = await this.#tx.$executeRaw`
      UPDATE idempotency_keys SET result = ${json}::jsonb WHERE id = ${id}::uuid`;
    if (updated === 0) {
      throw new Error("Idempotency key to complete was not found.");
    }
  }
}
