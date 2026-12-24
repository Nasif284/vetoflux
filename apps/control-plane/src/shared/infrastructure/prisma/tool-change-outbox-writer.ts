import {
  TOOL_CHANGED_SCHEMA_VERSION,
  TOOL_CHANGES_TOPIC,
  encodeToolChanged,
  type ToolChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "./rls-context.ts";

export interface ToolChangeRecord {
  id: string;
  workspaceId: string;
  eventType: string;
  change: ToolChanged;
}

export async function writeToolChange(
  tx: TransactionClient,
  record: ToolChangeRecord,
): Promise<void> {
  const payload = encodeToolChanged(record.change);

  await tx.$executeRaw`
    INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
    VALUES (${record.id}::uuid, ${record.workspaceId}::uuid, ${TOOL_CHANGES_TOPIC},
            ${record.eventType}, ${TOOL_CHANGED_SCHEMA_VERSION}, ${payload}::bytea)`;
}
