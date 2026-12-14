import { hashPassword, randomToken, verifyPassword } from "@vetoflux/crypto";
import type {
  PasswordCheck,
  PasswordHasher,
} from "../../application/ports/services/password-hasher.port.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";

/** Argon2id through `packages/crypto`, which owns the cost parameters (spec §12 Q10). */
export class Argon2PasswordHasher implements PasswordHasher {
  // Security: a real hash made eagerly at startup, so a missing user takes as long as a real one.
  readonly #dummyHash: Promise<string>;

  constructor() {
    this.#dummyHash = hashPassword(randomToken());
    // Avoids an unhandled rejection; verifyDummy still awaits the promise, so a failure is a 500.
    this.#dummyHash.catch(() => undefined);
  }

  async hash(password: PlainPassword): Promise<PasswordHash> {
    return PasswordHash.create(await hashPassword(password.reveal()));
  }

  async verify(hash: PasswordHash, password: PlainPassword): Promise<PasswordCheck> {
    return verifyPassword(hash.value, password.reveal());
  }

  async verifyDummy(password: PlainPassword): Promise<void> {
    await verifyPassword(await this.#dummyHash, password.reveal());
  }
}
