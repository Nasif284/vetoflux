import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { type ConfigChangeEventType } from "../../../domain/enums/config-change-event-type.enum.ts";
import { type ConfigChangeEntityType } from "../../../domain/enums/config-change-entity-type.enum.ts";

/** One config change in the same transaction. Security: ids only, no user-typed values (Q15). */
export interface ConfigChange {
  workspaceId: WorkspaceId;
  eventType: ConfigChangeEventType;
  entityType: ConfigChangeEntityType;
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
