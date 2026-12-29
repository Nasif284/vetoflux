import { randomToken, sha256 } from "@vetoflux/crypto";
import type {
  IPkceGenerator,
  IPkcePair,
} from "../../../application/ports/services/pkce-generator.port.ts";

const VERIFIER_BYTES = 32;

export function s256Challenge(verifier: string): string {
  return Buffer.from(sha256(verifier)).toString("base64url");
}

export class S256PkceGenerator implements IPkceGenerator {
  create(): IPkcePair {
    const verifier = randomToken(VERIFIER_BYTES);
    return { verifier, challenge: s256Challenge(verifier) };
  }
}
