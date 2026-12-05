/** Why a password sign-in failed. Logged only: the caller always gets the same error. */
export type SignInFailureReason =
  | "unknown_email"
  | "no_password"
  | "locked"
  | "wrong_password"
  /** The stored password hash changed while the password was being checked. Not counted. */
  | "changed_during_check";

/**
 * Security events for operators (spec Q18: logs only for now).
 * Events carry IDs only, never an email address, password or token, so a log leak exposes
 * nothing an attacker can use.
 */
export interface SecurityEventLog {
  /** `userId` is null when no account matched the email. */
  signInFailed(event: { userId: string | null; reason: SignInFailureReason }): void;
  accountLocked(event: { userId: string; lockedUntil: Date }): void;
  refreshReuseDetected(event: { userId: string; familyId: string }): void;
  /** A role stored in the database that the role matrix does not know (spec §10). */
  unknownRoleDenied(event: { userId: string; workspaceId: string }): void;
}
