import type { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface IUserProfile {
  userId: UserId;
  email: EmailAddress;
  displayName: string;
}

export interface ICurrentUserProfile extends IUserProfile {
  version: number;
}

export interface IUserDirectory {
  profileOf(userId: UserId): Promise<ICurrentUserProfile | null>;
}
