import { hash, parseOptions, verify } from "@node-rs/argon2";
import type { ParsedHashOptions } from "@node-rs/argon2";

const CURRENT = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};
const CURRENT_PREFIX = "$argon2id$v=19$";

export interface IPasswordCheck {
  valid: boolean;
  needsRehash: boolean;
}

export async function hashPassword(plain: string): Promise<string> {
  return hash(normalise(plain), CURRENT);
}

export async function verifyPassword(encoded: string, plain: string): Promise<IPasswordCheck> {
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

// Security: NFC, so one password typed in another Unicode form (é or e + accent) still matches.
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
