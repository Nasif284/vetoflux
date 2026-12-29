import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../../src/modules/identity/domain/value-objects/plain-password.value-object.ts";
import type {
  IPasswordCheck,
  IPasswordHasher,
} from "../../../../src/modules/identity/application/ports/services/password-hasher.port.ts";

export class FakePasswordHasher implements IPasswordHasher {
  readonly hashed: string[] = [];
  readonly verified: string[] = [];
  dummyVerifies = 0;
  readonly #passwordsByHash = new Map<string, string>();
  #needsRehash = false;

  seed(password: string): PasswordHash {
    const hash = PasswordHash.create(`$argon2id$seed$${String(this.#passwordsByHash.size + 1)}`);
    this.#passwordsByHash.set(hash.value, password);
    return hash;
  }

  requireRehash(): void {
    this.#needsRehash = true;
  }

  hash(password: PlainPassword): Promise<PasswordHash> {
    this.hashed.push(password.reveal());
    const hash = PasswordHash.create(`$argon2id$fake$${String(this.hashed.length)}`);
    this.#passwordsByHash.set(hash.value, password.reveal());
    return Promise.resolve(hash);
  }

  verify(hash: PasswordHash, password: PlainPassword): Promise<IPasswordCheck> {
    this.verified.push(hash.value);
    const valid = this.#passwordsByHash.get(hash.value) === password.reveal();
    return Promise.resolve({ valid, needsRehash: valid && this.#needsRehash });
  }

  verifyDummy(): Promise<void> {
    this.dummyVerifies += 1;
    return Promise.resolve();
  }
}
