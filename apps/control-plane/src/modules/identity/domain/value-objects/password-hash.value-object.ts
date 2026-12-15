import { IdentityErrors } from "../errors/identity.errors.ts";

const ARGON2ID_PREFIX = "$argon2id$";

export class PasswordHash {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(encoded: string): PasswordHash {
    if (!encoded.startsWith(ARGON2ID_PREFIX)) {
      throw IdentityErrors.passwordHashNotArgon2id();
    }
    return new PasswordHash(encoded);
  }
}
