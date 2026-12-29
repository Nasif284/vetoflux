import type { ICredentialOpener } from "../../../../src/modules/upstreams/application/ports/services/credential-opener.port.ts";
import type { ISealedCredential } from "../../../../src/modules/upstreams/application/ports/services/credential-sealer.port.ts";
import {
  AuthTypes,
  type AuthType,
} from "../../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { UpstreamsErrors } from "../../../../src/modules/upstreams/domain/errors/upstreams.errors.ts";
import type { CredentialBinding } from "../../../../src/modules/upstreams/domain/value-objects/credential-binding.value-object.ts";
import { UpstreamCredential } from "../../../../src/modules/upstreams/domain/value-objects/upstream-credential.value-object.ts";

export const OPENED_CREDENTIAL_VALUE = "opened-credential-value";

export class FakeCredentialOpener implements ICredentialOpener {
  readonly opened: { sealed: ISealedCredential; binding: CredentialBinding; authType: AuthType }[] =
    [];
  readonly openedWhileTransactionOpen: boolean[] = [];
  #failing = false;
  #isTransactionOpen: () => boolean = () => false;

  failNextOpens(): void {
    this.#failing = true;
  }

  watchTransaction(isOpen: () => boolean): void {
    this.#isTransactionOpen = isOpen;
  }

  open(
    sealed: ISealedCredential,
    binding: CredentialBinding,
    authType: AuthType,
  ): Promise<UpstreamCredential> {
    this.openedWhileTransactionOpen.push(this.#isTransactionOpen());
    if (this.#failing || authType === AuthTypes.NONE) {
      return Promise.reject(UpstreamsErrors.credentialUnavailable());
    }
    this.opened.push({ sealed, binding, authType });
    if (authType === AuthTypes.BASIC) {
      return Promise.resolve(UpstreamCredential.basic("opened-user", OPENED_CREDENTIAL_VALUE));
    }
    return Promise.resolve(
      authType === AuthTypes.CUSTOM_HEADER
        ? UpstreamCredential.header(OPENED_CREDENTIAL_VALUE)
        : UpstreamCredential.bearer(OPENED_CREDENTIAL_VALUE),
    );
  }
}
