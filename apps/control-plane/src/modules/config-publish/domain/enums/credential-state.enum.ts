export const CredentialStates = Object.freeze({
  NONE: "none",
  SEALED: "sealed",
  UNAVAILABLE: "unavailable",
} as const);

export type CredentialState = (typeof CredentialStates)[keyof typeof CredentialStates];

export const CREDENTIAL_STATE_VALUES: readonly CredentialState[] = Object.freeze(
  Object.values(CredentialStates),
);
