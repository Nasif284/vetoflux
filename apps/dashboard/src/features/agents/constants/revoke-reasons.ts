import type { RevokeReason } from "../interfaces/agents.interfaces.ts";

export const RevokeReasons = {
  ROTATED: "rotated",
  COMPROMISED: "compromised",
  UNUSED: "unused",
  OTHER: "other",
} as const satisfies Record<string, RevokeReason>;

export const REVOKE_REASON_LABELS: Record<RevokeReason, string> = {
  rotated: "Rotated",
  compromised: "Compromised",
  unused: "Unused",
  other: "Other",
};

export const REVOKE_REASON_OPTIONS = Object.values(RevokeReasons).map((value) => ({
  value,
  label: REVOKE_REASON_LABELS[value],
}));
