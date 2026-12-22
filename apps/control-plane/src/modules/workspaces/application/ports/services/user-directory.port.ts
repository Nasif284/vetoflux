import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface UserProfile {
  userId: UserId;
  email: EmailAddress;
  displayName: string;
}

export interface CurrentUserProfile extends UserProfile {
  /** The user's row version; Update my profile must send it back. */
  version: number;
}

export interface UserDirectory {
  profileOf(userId: UserId): Promise<CurrentUserProfile | null>;
}
