import type {
  ICurrentUserProfile,
  IUserDirectory,
  IUserProfile,
} from "../../../../src/modules/workspaces/application/ports/services/user-directory.port.ts";
import type { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";

export class InMemoryUserDirectory implements IUserDirectory {
  readonly #profiles = new Map<string, ICurrentUserProfile>();
  #failure: Error | null = null;

  add(profile: IUserProfile, version = 1): void {
    this.#profiles.set(profile.userId.value, { ...profile, version });
  }

  failWith(error: Error): void {
    this.#failure = error;
  }

  profileOf(userId: UserId): Promise<ICurrentUserProfile | null> {
    if (this.#failure !== null) {
      return Promise.reject(this.#failure);
    }
    return Promise.resolve(this.#profiles.get(userId.value) ?? null);
  }
}
