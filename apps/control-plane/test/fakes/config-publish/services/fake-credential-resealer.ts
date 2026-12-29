import type {
  ICredentialResealer,
  IResealBinding,
} from "../../../../src/modules/config-publish/application/ports/services/credential-resealer.port.ts";
import type { ISealedCredential } from "../../../../src/modules/config-publish/domain/value-objects/config-snapshot.value-object.ts";

/** "Seals" by naming the binding, so a test can see what each result belongs to. */
export class FakeCredentialResealer implements ICredentialResealer {
  readonly #failures = new Map<string, "unusable" | "throws">();

  failFor(upstreamId: string, how: "unusable" | "throws"): void {
    this.#failures.set(upstreamId, how);
  }

  reseal(sealed: ISealedCredential, binding: IResealBinding): Promise<ISealedCredential | null> {
    const failure = this.#failures.get(binding.upstreamId);
    if (failure === "throws") {
      return Promise.reject(new Error("the key service is down"));
    }
    if (failure === "unusable") {
      return Promise.resolve(null);
    }
    const { workspaceId, upstreamId, credentialVersion } = binding;
    const boundTo = `${workspaceId.value}|${upstreamId}|${String(credentialVersion)}`;
    return Promise.resolve({
      ...sealed,
      ciphertext: new TextEncoder().encode(boundTo),
      kekId: "fake-gateway",
    });
  }
}
