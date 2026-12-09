import { DomainError } from "@vetoflux/errors";

const ARGON2ID_PREFIX = "$argon2id$";

export class PasswordHash {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(encoded: string): PasswordHash {
    if (!encoded.startsWith(ARGON2ID_PREFIX)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Password hash is not an Argon2id hash.", {
        details: [{ field: "password_hash", rule: "argon2id" }],
      });
    }
    return new PasswordHash(encoded);
  }
}
