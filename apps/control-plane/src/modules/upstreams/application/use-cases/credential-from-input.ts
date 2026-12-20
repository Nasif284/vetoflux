import { ErrorRules } from "@vetoflux/errors";
import { AuthTypes, type AuthType } from "../../domain/enums/auth-type.enum.ts";
import { UpstreamsErrors } from "../../domain/errors/upstreams.errors.ts";
import { UpstreamCredential } from "../../domain/value-objects/upstream-credential.value-object.ts";
import type { CredentialInput } from "../ports/use-cases/add-upstream.use-case.port.ts";

type CredentialField = "secret" | "username" | "password";

function present(input: CredentialInput, field: CredentialField): string {
  const value = input[field];
  if (value === undefined) {
    throw UpstreamsErrors.credentialInvalid(`credential.${field}`, ErrorRules.REQUIRED);
  }
  return value;
}

function absent(input: CredentialInput, field: CredentialField): void {
  if (input[field] !== undefined) {
    throw UpstreamsErrors.credentialInvalid(`credential.${field}`, ErrorRules.NOT_ALLOWED);
  }
}

/** Builds the credential the auth type needs; null when none was sent (the entity decides). */
export function credentialFromInput(
  authType: AuthType,
  input: CredentialInput | undefined,
): UpstreamCredential | null {
  if (authType === AuthTypes.NONE) {
    if (input !== undefined) {
      throw UpstreamsErrors.credentialNotAllowed();
    }
    return null;
  }
  if (input === undefined) {
    return null;
  }
  if (authType === AuthTypes.BASIC) {
    const username = present(input, "username");
    const password = present(input, "password");
    absent(input, "secret");
    return UpstreamCredential.basic(username, password);
  }
  const secret = present(input, "secret");
  absent(input, "username");
  absent(input, "password");
  return authType === AuthTypes.BEARER
    ? UpstreamCredential.bearer(secret)
    : UpstreamCredential.header(secret);
}
