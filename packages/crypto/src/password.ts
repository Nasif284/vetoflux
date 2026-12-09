import { hash, parseOptions, verify } from "@node-rs/argon2";
import type { ParsedHashOptions } from "@node-rs/argon2";

// OWASP's Argon2id minimum (spec s4-sign-in §12 Q10). The library's defaults supply the
// algorithm (Argon2id) and version (0x13); CURRENT_PREFIX checks both on every stored hash.
// Changing any value makes old hashes report needsRehash, so users move at their next sign-in.
const CURRENT = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};
const CURRENT_PREFIX = "$argon2id$v=19$";

export interface PasswordCheck {
  valid: boolean;
  needsRehash: boolean;
}

/** Hashes `plain` (NFC-normalised) with Argon2id and a random salt; returns the PHC string. */
export async function hashPassword(plain: string): Promise<string> {
  return hash(normalise(plain), CURRENT);
}

/**
 * Checks `plain` against a PHC string from hashPassword. Never throws: a malformed hash is
 * `{ valid: false, needsRehash: false }`. `needsRehash` is true only for a valid password whose
 * hash used other parameters than the current ones.
 */
export async function verifyPassword(encoded: string, plain: string): Promise<PasswordCheck> {
  let used: ParsedHashOptions;
  let valid: boolean;
  try {
    used = parseOptions(encoded);
    valid = await verify(encoded, normalise(plain));
  } catch {
    // Security: fail closed. A hash the library cannot decode never lets anyone in.
    return { valid: false, needsRehash: false };
  }
  return { valid, needsRehash: valid && !usesCurrentParameters(encoded, used) };
}

// Security: the same password typed on another device may arrive in another Unicode form
// (é as one code point or as e + accent); NFC makes both hash the same.
function normalise(plain: string): string {
  return plain.normalize("NFC");
}

function usesCurrentParameters(encoded: string, used: ParsedHashOptions): boolean {
  return (
    encoded.startsWith(CURRENT_PREFIX) &&
    used.memoryCost === CURRENT.memoryCost &&
    used.timeCost === CURRENT.timeCost &&
    used.parallelism === CURRENT.parallelism &&
    used.outputLen === CURRENT.outputLen
  );
}
