import type { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../domain/value-objects/plain-password.value-object.ts";

export interface PasswordCheck {
  valid: boolean;
  needsRehash: boolean;
}

export interface PasswordHasher {
  hash(password: PlainPassword): Promise<PasswordHash>;

  verify(hash: PasswordHash, password: PlainPassword): Promise<PasswordCheck>;

  verifyDummy(password: PlainPassword): Promise<void>;
}
