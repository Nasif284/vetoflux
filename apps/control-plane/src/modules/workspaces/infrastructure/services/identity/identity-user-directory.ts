import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { GetUserProfile } from "../../../../identity/index.ts";
import type {
  CurrentUserProfile,
  UserDirectory,
} from "../../../application/ports/services/user-directory.port.ts";

// Security: identity's errors are not caught, so a failed lookup never reads as "no user".
export class IdentityUserDirectory implements UserDirectory {
  readonly #getUserProfile: GetUserProfile;

  constructor(deps: { getUserProfile: GetUserProfile }) {
    this.#getUserProfile = deps.getUserProfile;
  }

  async profileOf(userId: UserId): Promise<CurrentUserProfile | null> {
    const profile = await this.#getUserProfile.execute({ userId: userId.value });
    if (profile === null) {
      return null;
    }
    return {
      userId: UserId.create(profile.userId),
      email: EmailAddress.create(profile.email),
      displayName: profile.displayName,
      version: profile.version,
    };
  }
}
