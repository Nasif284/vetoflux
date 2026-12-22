import type {
  CurrentUserProfile,
  UserDirectory,
  UserProfile,
} from "../../../../src/modules/workspaces/application/ports/services/user-directory.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";

export class InMemoryUserDirectory implements UserDirectory {
  readonly #profiles = new Map<string, CurrentUserProfile>();
  #failure: Error | null = null;

  add(profile: UserProfile, version = 1): void {
    this.#profiles.set(profile.userId.value, { ...profile, version });
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  profileOf(userId: UserId): Promise<CurrentUserProfile | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#profiles.get(userId.value) ?? null);
  }
}
