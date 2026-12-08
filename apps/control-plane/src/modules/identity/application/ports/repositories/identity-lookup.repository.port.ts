import type { EmailAddress } from "../../../domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../domain/value-objects/user-id.value-object.ts";

/**
 * Lookups made before the user is known, so they run outside `IdentityTransaction.asUser`.
 * Each returns only a `UserId`: the caller then loads the user under that user's RLS context.
 */
export interface IdentityLookupRepository {
  /** Matches the email in any letter case. */
  findUserIdByEmail(email: EmailAddress): Promise<UserId | null>;
}
