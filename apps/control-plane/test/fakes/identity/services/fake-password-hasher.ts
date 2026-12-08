import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../../src/modules/identity/domain/value-objects/plain-password.value-object.ts";
import type { PasswordHasher } from "../../../../src/modules/identity/application/ports/services/password-hasher.port.ts";

// Hash n is "$argon2id$fake$n"; the password it stands for is kept here, never in the hash.
export class FakePasswordHasher implements PasswordHasher {
  readonly hashed: string[] = [];

  hash(password: PlainPassword): Promise<PasswordHash> {
    this.hashed.push(password.reveal());
    return Promise.resolve(PasswordHash.create(`$argon2id$fake$${String(this.hashed.length)}`));
  }
}
