import { AUTH_TYPE_LABELS, AuthTypes } from "../constants/auth-types.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { AuthType, UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export interface ICredentialLabels {
  readonly secret: string;
  readonly username: string;
  readonly password: string;
}

export function credentialLabels(kind: UpstreamKind, authType: AuthType): ICredentialLabels {
  return {
    secret:
      kind === UpstreamKinds.LLM_PROVIDER
        ? "API key"
        : authType === AuthTypes.CUSTOM_HEADER
          ? "Value"
          : "Bearer token",
    username: "Username",
    password: "Password",
  };
}

/** For the flat form: shorter, as the authentication type stands beside it. */
export function flatCredentialLabels(kind: UpstreamKind, authType: AuthType): ICredentialLabels {
  const labels = credentialLabels(kind, authType);
  return kind !== UpstreamKinds.LLM_PROVIDER && authType === AuthTypes.BEARER
    ? { ...labels, secret: "Token" }
    : labels;
}

/** For the dialog that replaces a saved credential. */
export function newCredentialLabels(kind: UpstreamKind, authType: AuthType): ICredentialLabels {
  return {
    secret:
      kind === UpstreamKinds.LLM_PROVIDER
        ? "New API key"
        : authType === AuthTypes.CUSTOM_HEADER
          ? "New value"
          : "New token",
    username: "Username",
    password: "New password",
  };
}

/** How the upstream gets its credential, in one or two words. */
export function authLabel(kind: UpstreamKind, authType: AuthType): string {
  return kind === UpstreamKinds.LLM_PROVIDER && authType !== AuthTypes.NONE
    ? "API key"
    : AUTH_TYPE_LABELS[authType];
}
