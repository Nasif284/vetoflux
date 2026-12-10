import type { User } from "../../../domain/entities/user.entity.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";

export interface UserRepository {
  /** The user, or null if there is none (or RLS hides it). */
  findById(id: UserId): Promise<User | null>;

  /**
   * Like `findById`, but locks the row until the transaction ends (`SELECT … FOR UPDATE`), so
   * two requests for the same user run one after the other. Null if there is none.
   */
  findByIdForUpdate(id: UserId): Promise<User | null>;

  /**
   * Inserts a new user row. Rejects with `DomainError("VF_CONFLICT")` when a user with the same
   * email exists in any letter case (the citext unique index), so a signup race fails cleanly.
   */
  add(user: User): Promise<void>;

  /**
   * Updates the row only if its `version` still equals `user.version`, and increments it.
   * Rejects with `DomainError("VF_VERSION_CONFLICT")` when the row changed since it was loaded.
   */
  save(user: User): Promise<void>;
}
