import { hashPassword, randomToken, verifyPassword } from "@vetoflux/crypto";
import type {
  PasswordCheck,
  PasswordHasher,
} from "../../application/ports/services/password-hasher.port.ts";
import { PasswordHash } from "../../domain/value-objects/password-hash.value-object.ts";
import type { PlainPassword } from "../../domain/value-objects/plain-password.value-object.ts";

/** Argon2id through `packages/crypto`, which owns the cost parameters (spec §12 Q10). */
export class Argon2PasswordHasher implements PasswordHasher {
  // Security: a real Argon2id hash with the current cost, made once at startup, so verifyDummy
  // does the same work as a real verify and a missing user takes as long as a real one. Made
  // eagerly (not on first use), so the first dummy verify is not slower than the rest.
  readonly #dummyHash: Promise<string>;

  constructor() {
    this.#dummyHash = hashPassword(randomToken());
    // Keeps a failure from crashing the process as an unhandled rejection before first use;
    // verifyDummy still awaits the original promise, so the failure reaches it (500).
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
