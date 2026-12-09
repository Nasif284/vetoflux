import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** The workspace and membership event types of this module (spec Q15). */
export type ConfigChangeEventType =
  | "workspace.created"
  | "membership.added"
  | "membership.role_changed"
  | "membership.removed"
  | "membership.invited"
  | "membership.invite_cancelled";

/**
 * One configuration change, saved in the same transaction as the change itself.
 * Security: events go to the audit ledger, so they carry ids only, never an email address, a
 * display name, a token or any other value a user typed (spec Q15).
 */
export interface ConfigChange {
  workspaceId: WorkspaceId;
  eventType: ConfigChangeEventType;
  entityType: "workspace" | "membership" | "invite";
  /** The changed row's UUID. */
  entityId: string;
  /** Null for system jobs. */
  actorUserId: UserId | null;
  actorIp: string | null;
  /** Field names only, never their values. */
  changedFields: readonly string[];
  /** A fixed sentence; never personal data. */
  summary: string;
  occurredAt: Date;
}

export interface ConfigChangeOutboxRepository {
  record(change: ConfigChange): Promise<void>;
}
