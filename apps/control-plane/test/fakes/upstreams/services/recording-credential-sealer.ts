import type {
  CredentialSealer,
  SealedCredential,
} from "../../../../src/modules/upstreams/application/ports/services/credential-sealer.port.ts";
import type { CredentialBinding } from "../../../../src/modules/upstreams/domain/value-objects/credential-binding.value-object.ts";
import type { UpstreamCredential } from "../../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";
import { UpstreamsErrors } from "../../../../src/modules/upstreams/domain/errors/upstreams.errors.ts";

export const RECORDING_KEK_ID = "local-test-1";

/** Returns counter bytes that never contain the plaintext; records only the bindings. */
export class RecordingCredentialSealer implements CredentialSealer {
  readonly bindings: CredentialBinding[] = [];
  readonly sealedWhileTransactionOpen: boolean[] = [];
  #failing = false;
  #isTransactionOpen: () => boolean = () => false;
  #duringSeal: (() => Promise<void>) | null = null;

  failNextSeals(): void {
    this.#failing = true;
  }

  watchTransaction(isOpen: () => boolean): void {
    this.#isTransactionOpen = isOpen;
  }

  /** Runs `action` once, inside the next seal call: a parallel writer that wins the race. */
  duringNextSeal(action: () => Promise<void>): void {
    this.#duringSeal = action;
  }

  async seal(_credential: UpstreamCredential, binding: CredentialBinding): Promise<SealedCredential> {
    this.sealedWhileTransactionOpen.push(this.#isTransactionOpen());
    if (this.#failing) {
      throw UpstreamsErrors.sealFailed();
    }
    const action = this.#duringSeal;
    this.#duringSeal = null;
    if (action !== null) {
      await action();
    }
    this.bindings.push(binding);
    const counter = this.bindings.length;
    return {
      ciphertext: new Uint8Array(32).fill(counter),
      nonce: new Uint8Array(12).fill(counter),
      wrappedDek: new Uint8Array(60).fill(counter),
      kekId: RECORDING_KEK_ID,
    };
  }
}
