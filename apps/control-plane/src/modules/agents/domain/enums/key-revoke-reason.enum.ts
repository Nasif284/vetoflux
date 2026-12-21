export const KeyRevokeReasons = Object.freeze({
  ROTATED: "rotated",
  COMPROMISED: "compromised",
  UNUSED: "unused",
  OTHER: "other",
} as const);

export type KeyRevokeReason = (typeof KeyRevokeReasons)[keyof typeof KeyRevokeReasons];

export const KEY_REVOKE_REASON_VALUES: readonly KeyRevokeReason[] = Object.freeze(
  Object.values(KeyRevokeReasons),
);
