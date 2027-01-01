import {
  CONFIG_CHANGED_SCHEMA_VERSION,
  CONFIG_CHANGES_TOPIC,
  encodeConfigChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "./rls-context.ts";

export interface IConfigChangeRecord {
  id: string;
  workspaceId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  entityNameAtEvent: string;
  actorUserId: string | null;
  actorIp: string | null;
  changedFields: readonly string[];
  summary: string;
  /** The version this change produced; 0 when it requested no publication. */
  configVersion: bigint;
  /** Only for changes of a policy version. */
  policyVersionNo?: number;
}

export async function writeConfigChange(
  tx: TransactionClient,
  record: IConfigChangeRecord,
): Promise<void> {
  const payload = encodeConfigChanged({
    changeType: record.eventType,
    entityType: record.entityType,
    entityId: record.entityId,
    entityNameAtEvent: record.entityNameAtEvent,
    actorUserId: record.actorUserId ?? "",
    actorIp: record.actorIp ?? "",
    changedFields: [...record.changedFields],
    summary: record.summary,
    configVersion: record.configVersion,
    policyVersionNo: record.policyVersionNo ?? 0,
  });

  await tx.$executeRaw`
    INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
    VALUES (${record.id}::uuid, ${record.workspaceId}::uuid, ${CONFIG_CHANGES_TOPIC},
            ${record.eventType}, ${CONFIG_CHANGED_SCHEMA_VERSION}, ${payload}::bytea)`;
}
