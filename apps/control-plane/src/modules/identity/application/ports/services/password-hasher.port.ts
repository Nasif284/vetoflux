import type { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../domain/value-objects/plain-password.value-object.ts";

export interface PasswordHasher {
  /** Argon2id hash of the password, with a new random salt each time. */
  hash(password: PlainPassword): Promise<PasswordHash>;
}
