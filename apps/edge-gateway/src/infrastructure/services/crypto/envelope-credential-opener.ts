import { openEnvelope, type IKeyEncryptionKey } from "@vetoflux/crypto";
import type { ICredentialOpener } from "../../../application/ports/services/credential-opener.port.ts";
import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { CredentialStates } from "../../../domain/enums/credential-state.enum.ts";
import { EdgeGatewayErrors } from "../../../domain/errors/edge-gateway.errors.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export class EnvelopeCredentialOpener implements ICredentialOpener {
  readonly #kek: IKeyEncryptionKey;

  constructor(kek: IKeyEncryptionKey) {
    this.#kek = kek;
  }

  async open(workspaceId: WorkspaceId, upstream: Upstream): Promise<UpstreamCredential | null> {
    if (upstream.credentialState === CredentialStates.NONE) {
      return null;
    }
    const plaintext = await this.#openEnvelope(workspaceId, upstream);
    if (plaintext === null) {
      throw EdgeGatewayErrors.gatewayUnavailable(new Error("The credential cannot be opened"));
    }
    try {
      return parseCredential(plaintext, upstream);
    } catch {
      // Security: no cause, because a JSON.parse error quotes the plaintext it could not read.
      throw EdgeGatewayErrors.gatewayUnavailable(new Error("The credential cannot be read"));
    } finally {
      // Security: the plaintext copy does not outlive the call.
      plaintext.fill(0);
    }
  }

  async #openEnvelope(
    workspaceId: WorkspaceId,
    { id, credential, credentialVersion }: Upstream,
  ): Promise<Uint8Array | null> {
    if (credential === null) {
      return null;
    }
    // Must equal the control plane's CredentialBinding; it ties the credential to one upstream.
    const binding = `vetoflux:upstream-credential:v1|${workspaceId.value}|${id}|${String(credentialVersion)}`;
    try {
      return await openEnvelope(this.#kek, credential, binding);
    } catch (error) {
      // Security: the cause comes from the KEK or the cipher and never holds the plaintext.
      throw EdgeGatewayErrors.gatewayUnavailable(error);
    }
  }
}

function parseCredential(plaintext: Uint8Array, upstream: Upstream): UpstreamCredential {
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(plaintext);
  const body: unknown = JSON.parse(text);
  switch (upstream.authType) {
    case AuthTypes.BEARER:
      return UpstreamCredential.bearer(textFields(body, ["secret"]).secret);
    case AuthTypes.CUSTOM_HEADER:
      return UpstreamCredential.customHeader(
        upstream.authHeaderName ?? "",
        textFields(body, ["secret"]).secret,
      );
    case AuthTypes.BASIC: {
      const { username, password } = textFields(body, ["username", "password"]);
      return UpstreamCredential.basic(username, password);
    }
    case AuthTypes.NONE:
      throw EdgeGatewayErrors.gatewayUnavailable();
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
    throw EdgeGatewayErrors.gatewayUnavailable();
  }
  return body as Record<Name, string>;
}
