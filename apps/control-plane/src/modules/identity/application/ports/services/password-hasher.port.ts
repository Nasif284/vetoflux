import type { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../domain/value-objects/plain-password.value-object.ts";

export interface PasswordCheck {
  valid: boolean;
  /** True when the hash was made with older cost settings and should be replaced. */
  needsRehash: boolean;
}

export interface PasswordHasher {
  /** Argon2id hash of the password, with a new random salt each time. */
  hash(password: PlainPassword): Promise<PasswordHash>;

  verify(hash: PasswordHash, password: PlainPassword): Promise<PasswordCheck>;

  /** Costs the same as `verify` and checks nothing, so a missing user takes as long as a real one. */
  verifyDummy(password: PlainPassword): Promise<void>;
}
