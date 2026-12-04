import type { Logger } from "@vetoflux/logger";
import type {
  SecurityEventLog,
  SignInFailureReason,
} from "../../application/ports/security-event-log.ts";

/**
 * Security events as log lines (spec Q18: logs only, no audit event yet). One `warn` line per
 * event, with IDs only: never an email, password or token, so a leaked log gives an attacker
 * nothing to use.
 */
export class PinoSecurityEventLog implements SecurityEventLog {
  readonly #logger: Logger;

  constructor(logger: Logger) {
    this.#logger = logger;
  }

  signInFailed(event: { userId: string | null; reason: SignInFailureReason }): void {
    this.#logger.warn({ event: "sign_in_failed", user_id: event.userId, reason: event.reason });
  }

  accountLocked(event: { userId: string; lockedUntil: Date }): void {
    this.#logger.warn({
      event: "account_locked",
      user_id: event.userId,
      locked_until: event.lockedUntil.toISOString(),
    });
  }

  refreshReuseDetected(event: { userId: string; familyId: string }): void {
    this.#logger.warn({
      event: "refresh_reuse_detected",
      user_id: event.userId,
      family_id: event.familyId,
    });
  }

  unknownRoleDenied(event: { userId: string; workspaceId: string }): void {
    this.#logger.warn({
      event: "unknown_role_denied",
      user_id: event.userId,
      workspace_id: event.workspaceId,
    });
  }
}
