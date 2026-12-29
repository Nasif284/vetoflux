import type { PasswordHash } from "../../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../../domain/value-objects/plain-password.value-object.ts";

export interface IPasswordCheck {
  valid: boolean;
  needsRehash: boolean;
}

export interface IPasswordHasher {
  hash(password: PlainPassword): Promise<PasswordHash>;

  verify(hash: PasswordHash, password: PlainPassword): Promise<IPasswordCheck>;

  verifyDummy(password: PlainPassword): Promise<void>;
}
