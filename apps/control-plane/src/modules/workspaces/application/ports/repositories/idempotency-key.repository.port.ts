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
  /** Used before with the same body; `result` is read back as JSON and checked by the use case. */
  | { status: "replay"; result: unknown }
  /** The key was used before with a different body. */
  | { status: "mismatch" };

/** `Idempotency-Key` records (§3.9) in the use case's transaction, so a failure rolls back too. */
export interface IdempotencyKeyRepository {
  /** Inserts the key or reads it; a concurrent request with the key waits for the first to end. */
  claim(input: IdempotencyKeyClaimInput): Promise<IdempotencyKeyClaim>;

  /** Stores the use case output as JSON, so a replay can return it. */
  complete(id: string, result: object): Promise<void>;
}
