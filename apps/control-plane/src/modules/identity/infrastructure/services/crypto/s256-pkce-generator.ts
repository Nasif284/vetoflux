import { randomToken, sha256 } from "@vetoflux/crypto";
import type {
  PkceGenerator,
  PkcePair,
} from "../../../application/ports/services/pkce-generator.port.ts";

const VERIFIER_BYTES = 32;

export function s256Challenge(verifier: string): string {
  return Buffer.from(sha256(verifier)).toString("base64url");
}

export class S256PkceGenerator implements PkceGenerator {
  create(): PkcePair {
    const verifier = randomToken(VERIFIER_BYTES);
    return { verifier, challenge: s256Challenge(verifier) };
  }
}
