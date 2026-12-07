import type { PasswordHasher } from "../../application/ports/password-hasher.ts";
import type { PlainPassword } from "../../domain/plain-password.ts";

// Never handed out by `hash`, so no password matches it.
const DUMMY_HASH = "fake-hash$dummy";

/**
 * A fast stand-in for Argon2id. Each hash is an opaque label; the password it stands for is
 * kept in a private map, so the hash text never contains the password.
 */
export class FakePasswordHasher implements PasswordHasher {
  /** How many checks ran, real or dummy (sign-in must always run exactly one). */
  verifyCalls = 0;
  /** Raise it to make earlier hashes need a rehash, like stronger Argon2id parameters. */
  parametersVersion = 1;

  /** Runs at the start of every `hash` and `verify` (also the dummy check), to inspect or change state. */
  onCall: (() => Promise<void> | void) | null = null;

  readonly #passwords = new Map<string, string>();
  #count = 0;

  async hash(password: PlainPassword): Promise<string> {
    await this.onCall?.();
    this.#count += 1;
    const encoded = `${this.#prefix()}${String(this.#count)}`;
    this.#passwords.set(encoded, password.value);
    return encoded;
  }

  async verify(encodedHash: string, password: PlainPassword): Promise<boolean> {
    this.verifyCalls += 1;
    await this.onCall?.();
    return this.#passwords.get(encodedHash) === password.value;
  }

  verifyAgainstDummy(password: PlainPassword): Promise<false> {
    // Like the real adapter: one full check against a hash no account has, so it counts too.
    return this.verify(DUMMY_HASH, password).then(() => false as const);
  }

  needsRehash(encodedHash: string): boolean {
    return !encodedHash.startsWith(this.#prefix());
  }

  #prefix(): string {
    return `fake-hash$v=${String(this.parametersVersion)}$`;
  }
}
