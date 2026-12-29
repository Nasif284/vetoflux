import type { SignupRequest } from "../../../domain/entities/signup-request.entity.ts";
import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";

export interface ISignupRequestRepository {
  add(request: SignupRequest): Promise<void>;

  findByHash(hash: TokenHash): Promise<SignupRequest | null>;

  findByHashForUpdate(hash: TokenHash): Promise<SignupRequest | null>;

  save(request: SignupRequest): Promise<void>;

  countCreatedSince(email: EmailAddress, since: Date): Promise<number>;
}
