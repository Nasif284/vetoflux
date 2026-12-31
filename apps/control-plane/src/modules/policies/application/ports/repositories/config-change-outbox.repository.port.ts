import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigChangeEntityType } from "../../../domain/enums/config-change-entity-type.enum.ts";
import type { ConfigChangeEventType } from "../../../domain/enums/config-change-event-type.enum.ts";

export interface IConfigChange {
  workspaceId: WorkspaceId;
  eventType: ConfigChangeEventType;
  entityType: ConfigChangeEntityType;
  entityId: string;
  entityNameAtEvent: string;
  actorUserId: UserId | null;
  actorIp: string | null;
  changedFields: readonly string[];
  summary: string;
  occurredAt: Date;
  configVersion: bigint;
  policyVersionNo: number;
}

export interface IConfigChangeOutboxRepository {
  record(change: IConfigChange): Promise<void>;
}
