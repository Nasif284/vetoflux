import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

/** A signed-in user's profile, as identity stores it. */
export interface UserProfile {
  userId: UserId;
  email: EmailAddress;
  displayName: string;
}

/** Reads user profiles from the identity module (spec Q1: workspaces depends on identity). */
export interface UserDirectory {
  /** The user's profile, or null when the user row no longer exists. */
  profileOf(userId: UserId): Promise<UserProfile | null>;
}
