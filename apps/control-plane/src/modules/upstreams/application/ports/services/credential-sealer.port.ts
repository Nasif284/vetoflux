import type { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

export interface SealedCredential {
  ciphertext: Uint8Array;
  nonce: Uint8Array;
  wrappedDek: Uint8Array;
  kekId: string;
}

export interface CredentialSealer {
  seal(credential: UpstreamCredential, binding: CredentialBinding): Promise<SealedCredential>;
}
