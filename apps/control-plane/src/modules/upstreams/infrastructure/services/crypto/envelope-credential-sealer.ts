import { type KeyEncryptionKey, sealEnvelope } from "@vetoflux/crypto";
import type {
  CredentialSealer,
  SealedCredential,
} from "../../../application/ports/services/credential-sealer.port.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

const encoder = new TextEncoder();

// See docs/specs/s4-agents-upstreams.md §3.5 for the envelope and the associated data.
export class EnvelopeCredentialSealer implements CredentialSealer {
  readonly #kek: KeyEncryptionKey;

  constructor(kek: KeyEncryptionKey) {
    this.#kek = kek;
  }

  async seal(
    credential: UpstreamCredential,
    binding: CredentialBinding,
  ): Promise<SealedCredential> {
    const plaintext = encoder.encode(credential.toPlaintext().reveal());
    try {
      const envelope = await sealEnvelope(this.#kek, plaintext, binding.associatedData());
      return {
        ciphertext: envelope.ciphertext,
        nonce: envelope.nonce,
        wrappedDek: envelope.wrappedDek,
        kekId: envelope.kekId,
      };
    } catch (error) {
      // Security: the cause comes from the KEK or the cipher and never holds the plaintext.
      throw UpstreamsErrors.sealFailed(error);
    } finally {
      // Security: the plaintext copy does not outlive the call.
      plaintext.fill(0);
    }
  }
}
