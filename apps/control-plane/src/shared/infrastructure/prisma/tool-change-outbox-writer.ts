import {
  TOOL_CHANGED_SCHEMA_VERSION,
  TOOL_CHANGES_TOPIC,
  encodeToolChanged,
  type ToolChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "./rls-context.ts";

export interface IToolChangeRecord {
  id: string;
  workspaceId: string;
  eventType: string;
  change: ToolChanged;
}

/** One statement for all of them, because a sync can change 1000 tools at once. */
export async function writeToolChanges(
  tx: TransactionClient,
  records: readonly IToolChangeRecord[],
): Promise<void> {
  if (records.length === 0) {
    return;
  }
  const rows = records.map(({ id, workspaceId, eventType, change }) => ({
    id,
    workspace_id: workspaceId,
    event_type: eventType,
    payload: Buffer.from(encodeToolChanged(change)).toString("base64"),
  }));
  await tx.$executeRaw`
    INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
    SELECT r.id, r.workspace_id, ${TOOL_CHANGES_TOPIC}, r.event_type,
           ${TOOL_CHANGED_SCHEMA_VERSION}::integer, decode(r.payload, 'base64')
    FROM json_to_recordset(${JSON.stringify(rows)}::json)
      AS r(id uuid, workspace_id uuid, event_type text, payload text)`;
}
