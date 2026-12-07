import type {
  SecurityEventLog,
  SignInFailureReason,
} from "../../application/ports/security-event-log.ts";

export type RecordedSecurityEvent = {
  type: "signInFailed" | "accountLocked" | "refreshReuseDetected" | "unknownRoleDenied";
} & Record<string, unknown>;

/** Keeps every event in order, so tests can check what was logged. */
export class RecordingSecurityEventLog implements SecurityEventLog {
  readonly events: RecordedSecurityEvent[] = [];

  signInFailed(event: { userId: string | null; reason: SignInFailureReason }): void {
    this.events.push({ type: "signInFailed", ...event });
  }

  accountLocked(event: { userId: string; lockedUntil: Date }): void {
    this.events.push({ type: "accountLocked", ...event });
  }

  refreshReuseDetected(event: { userId: string; familyId: string }): void {
    this.events.push({ type: "refreshReuseDetected", ...event });
  }

  unknownRoleDenied(event: { userId: string; workspaceId: string }): void {
    this.events.push({ type: "unknownRoleDenied", ...event });
  }
}
