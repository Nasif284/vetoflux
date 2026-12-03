import type { PlainPassword } from "../../domain/plain-password.ts";

/** Argon2id password hashing. The adapter wraps `@vetoflux/crypto`. */
export interface PasswordHasher {
  /** Returns the Argon2id encoded string (algorithm, parameters, salt and hash in one value). */
  hash(password: PlainPassword): Promise<string>;

  verify(encodedHash: string, password: PlainPassword): Promise<boolean>;

  /**
   * Does the same work as `verify` against a fixed dummy hash and always gives `false`.
   * Sign-in calls it when there is no real hash to check (unknown email, Google-only user),
   * so a response's timing does not tell an attacker whether the account exists.
   */
  verifyAgainstDummy(password: PlainPassword): Promise<false>;

  /** True when the hash was made with weaker parameters than today's, so it should be redone. */
  needsRehash(encodedHash: string): boolean;
}
