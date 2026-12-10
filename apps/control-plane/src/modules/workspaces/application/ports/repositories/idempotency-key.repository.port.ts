import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IdempotencyKeyClaimInput {
  userId: UserId;
  /** The route the key belongs to, with the workspace for workspace routes (spec §3.9). */
  scope: string;
  /** The `Idempotency-Key` header, already validated. */
  key: string;
  /** SHA-256 of the validated request body, 32 bytes. */
  requestHash: Uint8Array;
  now: Date;
}

export type IdempotencyKeyClaim =
  /** First use of the key: run the use case, then `complete(id, result)`. */
  | { status: "new"; id: string }
  /**
   * The key was used before with the same body. `result` is what `complete` stored, read back as
   * JSON: the use case checks its shape before trusting it.
   */
  | { status: "replay"; result: unknown }
  /** The key was used before with a different body. */
  | { status: "mismatch" };

/**
 * `Idempotency-Key` records (spec §3.9). Both methods run inside the use case's transaction, so a
 * failed request rolls its key back too and a retry runs again.
 */
export interface IdempotencyKeyRepository {
  /**
   * Inserts the key, or reads the existing one. A concurrent request with the same key waits
   * until the first one commits or rolls back.
   */
  claim(input: IdempotencyKeyClaimInput): Promise<IdempotencyKeyClaim>;

  /** Stores the use case output as JSON, so a replay can return it. */
  complete(id: string, result: object): Promise<void>;
}
