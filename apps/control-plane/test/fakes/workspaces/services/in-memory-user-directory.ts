import type {
  UserDirectory,
  UserProfile,
} from "../../../../src/modules/workspaces/application/ports/services/user-directory.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";

export class InMemoryUserDirectory implements UserDirectory {
  readonly #profiles = new Map<string, UserProfile>();
  #failure: Error | null = null;

  add(profile: UserProfile): void {
    this.#profiles.set(profile.userId.value, profile);
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  profileOf(userId: UserId): Promise<UserProfile | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#profiles.get(userId.value) ?? null);
  }
}
