import { randomToken, sha256 } from "@vetoflux/crypto";
import type {
  PkceGenerator,
  PkcePair,
} from "../../application/ports/services/pkce-generator.port.ts";

// 32 random bytes → 43 base64url characters: RFC 7636 §4.1's minimum length, all unreserved.
const VERIFIER_BYTES = 32;

/** RFC 7636 S256: BASE64URL(SHA-256(ASCII(verifier))), without padding. */
export function s256Challenge(verifier: string): string {
  return Buffer.from(sha256(verifier)).toString("base64url");
}

export class S256PkceGenerator implements PkceGenerator {
  create(): PkcePair {
    const verifier = randomToken(VERIFIER_BYTES);
    return { verifier, challenge: s256Challenge(verifier) };
  }
}
