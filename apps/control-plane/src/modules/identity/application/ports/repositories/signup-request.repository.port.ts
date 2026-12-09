import type { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface SignupRequestRepository {
  /** Inserts a new request row. Rejects if the id or token hash already exists. */
  add(request: SignupRequest): Promise<void>;

  /** The request with this hash, whatever its state (used, expired). Null if none. */
  findByHash(hash: TokenHash): Promise<SignupRequest | null>;

  /**
   * Like `findByHash`, but locks the row until the transaction ends (`SELECT … FOR UPDATE`),
   * so two uses of one link cannot both succeed.
   */
  findByHashForUpdate(hash: TokenHash): Promise<SignupRequest | null>;

  /** Writes `used_at`, the only column that ever changes on a sign-up request. */
  save(request: SignupRequest): Promise<void>;

  /**
   * How many requests for this email (any letter case) were created at or after `since`, used
   * or not. Also locks the email for the rest of the transaction, so two concurrent starts for
   * one email cannot both pass a limit check on the count.
   */
  countCreatedSince(email: EmailAddress, since: Date): Promise<number>;
}
