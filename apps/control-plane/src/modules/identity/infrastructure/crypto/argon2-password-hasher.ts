import { hashPassword, passwordNeedsRehash, randomToken, verifyPassword } from "@vetoflux/crypto";
import type { PasswordHasher } from "../../application/ports/password-hasher.ts";
import type { PlainPassword } from "../../domain/plain-password.ts";

/** Argon2id password hashing through `@vetoflux/crypto` (spec Q4). */
export class Argon2PasswordHasher implements PasswordHasher {
  // Made on first use, then reused. A promise, so two sign-ins arriving together share one.
  #dummyHash: Promise<string> | null = null;

  hash(password: PlainPassword): Promise<string> {
    return hashPassword(password.value);
  }

  verify(encodedHash: string, password: PlainPassword): Promise<boolean> {
    return verifyPassword(encodedHash, password.value);
  }

  /**
   * Runs a full Argon2 check against a hash of a random password nobody knows, then answers
   * false. Sign-in uses it when no real hash exists, so an unknown email takes as long as a
   * wrong password and timing does not reveal which accounts exist.
   */
  async verifyAgainstDummy(password: PlainPassword): Promise<false> {
    this.#dummyHash ??= hashPassword(randomToken());
    await verifyPassword(await this.#dummyHash, password.value);
    return false;
  }

  needsRehash(encodedHash: string): boolean {
    return passwordNeedsRehash(encodedHash);
  }
}
