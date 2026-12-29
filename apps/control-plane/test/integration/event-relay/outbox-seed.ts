import { CONFIG_CHANGES_TOPIC } from "@vetoflux/events";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { WORKSPACE_A } from "../upstreams/upstreams-seed.ts";

export interface ISeededOutboxRow {
  id: string;
  workspaceId?: string;
  topic?: string;
  eventType?: string;
  schemaVersion?: number;
  payload?: Uint8Array;
  createdAt?: string;
  /** Null (the default) leaves the row unsent. */
  sentDaysAgo?: number | null;
  attempts?: number;
}

/** Inserted as the admin; seq is never named, so the database assigns it in call order. */
export function insertOutboxRow(db: PrismaClient, row: ISeededOutboxRow): Promise<number> {
  return db.$executeRaw`
    INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload,
                               created_at, published_at, attempts)
    VALUES (${row.id}::uuid, ${row.workspaceId ?? WORKSPACE_A}::uuid,
            ${row.topic ?? CONFIG_CHANGES_TOPIC}, ${row.eventType ?? "key.revoked"},
            ${row.schemaVersion ?? 1}::integer, ${Buffer.from(row.payload ?? [1, 2, 3])}::bytea,
            ${row.createdAt ?? "2026-12-29T09:00:00Z"}::timestamptz,
            now() - (${row.sentDaysAgo ?? null}::double precision * interval '1 day'),
            ${row.attempts ?? 0}::integer)`;
}
