import type { AuthType } from "../../../domain/enums/auth-type.enum.ts";
import type { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { ISealedCredential } from "./credential-sealer.port.ts";

export interface ICredentialOpener {
  /** Throws `credentialUnavailable` if it cannot be opened; never returns an empty credential. */
  open(
    sealed: ISealedCredential,
    binding: CredentialBinding,
    authType: AuthType,
  ): Promise<UpstreamCredential>;
}
