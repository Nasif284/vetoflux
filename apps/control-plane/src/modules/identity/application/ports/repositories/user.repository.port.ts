import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface UserRepository {
  /** The user, or null if there is none (or RLS hides it). */
  findById(id: UserId): Promise<User | null>;

  /** Like `findById`, but locked FOR UPDATE so two requests for one user run in turn. */
  findByIdForUpdate(id: UserId): Promise<User | null>;

  /** Inserts a user; VF_CONFLICT when the email exists in any letter case. */
  add(user: User): Promise<void>;

  /** Updates only if `version` still matches, else VF_VERSION_CONFLICT; increments the version. */
  save(user: User): Promise<void>;
}
