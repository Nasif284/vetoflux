import { type KeyEncryptionKey, openEnvelope, sealEnvelope } from "@vetoflux/crypto";
import type {
  CredentialResealer,
  ResealBinding,
} from "../../../application/ports/services/credential-resealer.port.ts";
import type { SealedCredential } from "../../../domain/value-objects/config-snapshot.value-object.ts";

// Must equal CredentialBinding.associatedData in the upstreams module, which sealed these.
const STORED_LABEL = "vetoflux:upstream-credential:v1";
// The gateway opens credentials with this label, so changing it breaks every upstream call.
const GATEWAY_LABEL = "vetoflux:gateway-credential:v1";

export class EnvelopeCredentialResealer implements CredentialResealer {
  readonly #stored: KeyEncryptionKey;
  readonly #gateway: KeyEncryptionKey;

  constructor(keks: { stored: KeyEncryptionKey; gateway: KeyEncryptionKey }) {
    this.#stored = keks.stored;
    this.#gateway = keks.gateway;
  }

  async reseal(sealed: SealedCredential, binding: ResealBinding): Promise<SealedCredential | null> {
    const plaintext = await openEnvelope(this.#stored, sealed, labelled(STORED_LABEL, binding));
    if (plaintext === null) {
      return null;
    }
    try {
      return await sealEnvelope(this.#gateway, plaintext, labelled(GATEWAY_LABEL, binding));
    } finally {
      // Security: the plaintext copy does not outlive the call.
      plaintext.fill(0);
    }
  }
}

function labelled(label: string, binding: ResealBinding): string {
  const { workspaceId, upstreamId, credentialVersion } = binding;
  return `${label}|${workspaceId.value}|${upstreamId}|${String(credentialVersion)}`;
}
