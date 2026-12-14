import type { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface SignupRequestRepository {
  /** Inserts a new request row. Rejects if the id or token hash already exists. */
  add(request: SignupRequest): Promise<void>;

  /** The request with this hash, whatever its state (used, expired). Null if none. */
  findByHash(hash: TokenHash): Promise<SignupRequest | null>;

  /** Like `findByHash`, but locked FOR UPDATE so two uses of one link cannot both succeed. */
  findByHashForUpdate(hash: TokenHash): Promise<SignupRequest | null>;

  /** Writes `used_at`, the only column that ever changes on a sign-up request. */
  save(request: SignupRequest): Promise<void>;

  /** Requests for this email since `since`; also locks the email so concurrent starts serialize. */
  countCreatedSince(email: EmailAddress, since: Date): Promise<number>;
}
