import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { type ExternalLoginProvider } from "../../../domain/enums/external-login-provider.enum.ts";

export interface IIdentityLookupRepository {
  findUserIdByEmail(email: EmailAddress): Promise<UserId | null>;

  findUserIdByRefreshTokenHash(hash: TokenHash): Promise<UserId | null>;

  findUserIdByActionTokenHash(hash: TokenHash): Promise<UserId | null>;

  findUserIdByExternalLogin(
    provider: ExternalLoginProvider,
    providerUserId: string,
  ): Promise<UserId | null>;
}
