import { type IKeyEncryptionKey, openEnvelope } from "@vetoflux/crypto";
import type { ICredentialOpener } from "../../../application/ports/services/credential-opener.port.ts";
import type { ISealedCredential } from "../../../application/ports/services/credential-sealer.port.ts";
import { AuthTypes, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";

export class EnvelopeCredentialOpener implements ICredentialOpener {
  readonly #kek: IKeyEncryptionKey;

  constructor(kek: IKeyEncryptionKey) {
    this.#kek = kek;
  }

  async open(
    sealed: ISealedCredential,
    binding: CredentialBinding,
    authType: AuthType,
  ): Promise<UpstreamCredential> {
    const plaintext = await this.#openEnvelope(sealed, binding);
    if (plaintext === null) {
      throw UpstreamsErrors.credentialUnavailable();
    }
    try {
      return parseCredential(plaintext, authType);
    } catch {
      // Security: no cause, because a JSON.parse error quotes the plaintext it could not read.
      throw UpstreamsErrors.credentialUnavailable();
    } finally {
      // Security: the plaintext copy does not outlive the call.
      plaintext.fill(0);
    }
  }

  async #openEnvelope(
    sealed: ISealedCredential,
    binding: CredentialBinding,
  ): Promise<Uint8Array | null> {
    try {
      return await openEnvelope(this.#kek, sealed, binding.associatedData());
    } catch (error) {
      // Security: the cause comes from the KEK or the cipher and never holds the plaintext.
      throw UpstreamsErrors.credentialUnavailable(error);
    }
  }
}

function parseCredential(plaintext: Uint8Array, authType: AuthType): UpstreamCredential {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(plaintext);
  const body: unknown = JSON.parse(text);
  switch (authType) {
    case AuthTypes.BEARER:
      return UpstreamCredential.bearer(textFields(body, ["secret"]).secret);
    case AuthTypes.CUSTOM_HEADER:
      return UpstreamCredential.header(textFields(body, ["secret"]).secret);
    case AuthTypes.BASIC: {
      const { username, password } = textFields(body, ["username", "password"]);
      return UpstreamCredential.basic(username, password);
    }
    case AuthTypes.NONE:
      throw UpstreamsErrors.credentialUnavailable();
  }
}

/** The body's fields, if it has exactly these names and every value is text. */
function textFields<Name extends string>(
  body: unknown,
  names: readonly Name[],
): Record<Name, string> {
  const fields = new Map(Object.entries(Object(body) as object));
  const hasOnlyText = names.every((name) => typeof fields.get(name) === "string");
  if (Array.isArray(body) || fields.size !== names.length || !hasOnlyText) {
    throw UpstreamsErrors.credentialUnavailable();
  }
  return body as Record<Name, string>;
}
