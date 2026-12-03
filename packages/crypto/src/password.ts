import { hash, verify } from "@node-rs/argon2";

/** Argon2id cost settings. Memory is in KiB, as in the `m=` field of the PHC string. */
export interface Argon2idParams {
  memoryKiB: number;
  timeCost: number;
  parallelism: number;
}

/**
 * The reviewed password-hashing settings: OWASP's Argon2id minimum (19 MiB, 2 passes, 1 lane),
 * spec s4-sign-in Q4. Raising them later is safe: `passwordNeedsRehash` tells sign-in to
 * rehash old hashes on the next successful login.
 */
export const PASSWORD_HASH_PARAMS: Readonly<Argon2idParams> = Object.freeze({
  memoryKiB: 19456,
  timeCost: 2,
  parallelism: 1,
});

// The only stored format we accept: Argon2id, version 19 (0x13), then m, t, p, salt and hash.
// Anything else (argon2i, argon2d, an old version, garbage) is refused before the library sees
// it, so a weaker algorithm can never be slipped into the users table and still verify.
const ARGON2ID_PHC =
  /^\$argon2id\$v=19\$m=(\d{1,10}),t=(\d{1,10}),p=(\d{1,3})\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/;

function parseArgon2id(encoded: string): Argon2idParams | null {
  const match = ARGON2ID_PHC.exec(encoded);
  if (match === null) {
    return null;
  }
  const [, memory, time, lanes] = match;
  return {
    memoryKiB: Number(memory),
    timeCost: Number(time),
    parallelism: Number(lanes),
  };
}

/** Hashes a password with Argon2id and a new random salt. Returns the PHC string to store. */
export async function hashPassword(
  plain: string,
  params: Argon2idParams = PASSWORD_HASH_PARAMS,
): Promise<string> {
  // The library's default algorithm is Argon2id. We cannot name it here: the library exports it
  // as a const enum, which isolated-module builds cannot read. So check the output instead.
  const encoded = await hash(plain, {
    memoryCost: params.memoryKiB,
    timeCost: params.timeCost,
    parallelism: params.parallelism,
  });
  if (parseArgon2id(encoded) === null) {
    throw new Error("password hashing did not produce an Argon2id v19 hash");
  }
  return encoded;
}

/**
 * True only if `encoded` is an Argon2id hash of `plain`. Never throws for bad input:
 * a malformed or non-Argon2id hash simply does not match.
 */
export async function verifyPassword(encoded: string, plain: string): Promise<boolean> {
  if (parseArgon2id(encoded) === null) {
    return false;
  }
  try {
    return await verify(encoded, plain);
  } catch {
    // A hash that passed the format check but that the library still rejects (for example a
    // salt that is too short) is treated as "does not match". Sign-in must fail, not crash.
    return false;
  }
}

/** True when the stored hash is weaker than `params`, or is not a usable Argon2id hash. */
export function passwordNeedsRehash(
  encoded: string,
  params: Argon2idParams = PASSWORD_HASH_PARAMS,
): boolean {
  const stored = parseArgon2id(encoded);
  if (stored === null) {
    return true;
  }
  return (
    stored.memoryKiB < params.memoryKiB ||
    stored.timeCost < params.timeCost ||
    stored.parallelism < params.parallelism
  );
}
