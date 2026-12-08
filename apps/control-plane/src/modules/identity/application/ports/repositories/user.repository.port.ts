import type { User } from "../../../domain/entities/user.entity.ts";

export interface UserRepository {
  /**
   * Inserts a new user row. Rejects with `DomainError("VF_CONFLICT")` when a user with the same
   * email exists in any letter case (the citext unique index), so a signup race fails cleanly.
   */
  add(user: User): Promise<void>;
}
