import { randomToken, sha256 } from "@vetoflux/crypto";
import type {
  SecureToken,
  SecureTokenFactory,
} from "../../application/ports/secure-token-factory.ts";

/** Refresh-cookie and emailed-link tokens: 32 random bytes, stored only as their SHA-256. */
export class RandomTokenFactory implements SecureTokenFactory {
  create(): SecureToken {
    const token = randomToken();
    return { token, hash: sha256(token) };
  }

  hash(token: string): Uint8Array {
    return sha256(token);
  }
}
