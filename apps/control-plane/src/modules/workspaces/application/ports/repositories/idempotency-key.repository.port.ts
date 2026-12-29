import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IIdempotencyKeyClaimInput {
  userId: UserId;
  scope: string;
  key: string;
  requestHash: Uint8Array;
  now: Date;
}

export type IdempotencyKeyClaim =
  | { status: "new"; id: string }
  | { status: "replay"; result: unknown }
  | { status: "mismatch" };

export interface IIdempotencyKeyRepository {
  claim(input: IIdempotencyKeyClaimInput): Promise<IdempotencyKeyClaim>;

  complete(id: string, result: object): Promise<void>;
}
