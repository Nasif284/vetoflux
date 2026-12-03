import type { Email } from "../../domain/email.ts";
import type { User } from "../../domain/user.ts";

/**
 * Users, inside one unit of work. Google's external-login methods come with Part B.
 */
export interface UserStore {
  /** Looks up by email, case-insensitively. Runs before the user is known (sign-in). */
  findForLogin(email: Email): Promise<User | null>;

  findById(id: string): Promise<User | null>;

  /**
   * Saves a new user.
   * Throws `DomainError("VF_CONFLICT")` if the email is taken in any letter case, so the unit
   * of work rolls back and nothing else from the sign-up is kept.
   */
  insert(user: User): Promise<void>;

  /**
   * Saves changes, only if the stored version equals `user.version`, and bumps the version.
   * Throws `DomainError("VF_CONFLICT")` otherwise: another request changed the user first, and
   * overwriting it could undo a lock or a failed-login count.
   */
  update(user: User): Promise<void>;
}
