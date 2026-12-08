import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../../src/modules/identity/domain/value-objects/plain-password.value-object.ts";
import type {
  PasswordCheck,
  PasswordHasher,
} from "../../../../src/modules/identity/application/ports/services/password-hasher.port.ts";

// Hash n is "$argon2id$fake$n"; the password it stands for is kept here, never in the hash.
export class FakePasswordHasher implements PasswordHasher {
  /** Passwords given to `hash`, in order. */
  readonly hashed: string[] = [];
  /** Hashes given to `verify`, in order. */
  readonly verified: string[] = [];
  dummyVerifies = 0;
  readonly #passwordsByHash = new Map<string, string>();
  #needsRehash = false;

  /** A hash for a user built by a test; not recorded in `hashed`. */
  seed(password: string): PasswordHash {
    const hash = PasswordHash.create(`$argon2id$seed$${String(this.#passwordsByHash.size + 1)}`);
    this.#passwordsByHash.set(hash.value, password);
    return hash;
  }

  /** From now on, a successful `verify` reports that the hash should be replaced. */
  requireRehash(): void {
    this.#needsRehash = true;
  }

  hash(password: PlainPassword): Promise<PasswordHash> {
    this.hashed.push(password.reveal());
    const hash = PasswordHash.create(`$argon2id$fake$${String(this.hashed.length)}`);
    this.#passwordsByHash.set(hash.value, password.reveal());
    return Promise.resolve(hash);
  }

  verify(hash: PasswordHash, password: PlainPassword): Promise<PasswordCheck> {
    this.verified.push(hash.value);
    const valid = this.#passwordsByHash.get(hash.value) === password.reveal();
    return Promise.resolve({ valid, needsRehash: valid && this.#needsRehash });
  }

  verifyDummy(): Promise<void> {
    this.dummyVerifies += 1;
    return Promise.resolve();
  }
}
