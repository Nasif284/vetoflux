import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type ExternalLoginProvider } from "../../../domain/enums/external-login-provider.enum.ts";

/** Lookups before the user is known (outside asUser); each returns only a UserId. */
export interface IdentityLookupRepository {
  /** Matches the email in any letter case. */
  findUserIdByEmail(email: EmailAddress): Promise<UserId | null>;

  /** The owner of the refresh token with this hash, whatever its state (rotated, revoked, expired). */
  findUserIdByRefreshTokenHash(hash: TokenHash): Promise<UserId | null>;

  /** The owner of the action token with this hash, whatever its purpose or state (used, expired). */
  findUserIdByActionTokenHash(hash: TokenHash): Promise<UserId | null>;

  /** The user linked to this provider account (exact `providerUserId` match). */
  findUserIdByExternalLogin(
    provider: ExternalLoginProvider,
    providerUserId: string,
  ): Promise<UserId | null>;
}
