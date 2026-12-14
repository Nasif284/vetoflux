import {
  CONFIG_CHANGED_SCHEMA_VERSION,
  CONFIG_CHANGES_TOPIC,
  encodeConfigChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "../../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ConfigChange,
  ConfigChangeOutboxRepository,
} from "../../../application/ports/repositories/config-change-outbox.repository.port.ts";

export interface ConfigChangeOutboxSettings {
  /** Makes the row id (UUIDv7), which is also the Kafka event's event_id. */
  newId: () => string;
}

/** Saves a ConfigChanged event in the caller's transaction; the relay adds the envelope. */
export class PrismaConfigChangeOutboxRepository implements ConfigChangeOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: ConfigChangeOutboxSettings) {
    this.#tx = tx;
    this.#newId = settings.newId;
  }

  async record(change: ConfigChange): Promise<void> {
    // Security: ids and field names only; no names in the audit ledger (spec Q15).
    const payload = encodeConfigChanged({
      changeType: change.eventType,
      entityType: change.entityType,
      entityId: change.entityId,
      entityNameAtEvent: "",
      actorUserId: change.actorUserId?.value ?? "",
      actorIp: change.actorIp ?? "",
      changedFields: [...change.changedFields],
      summary: change.summary,
      configVersion: 0n,
      policyVersionNo: 0,
    });

    // Raw INSERT of only s4_app's columns, no RETURNING; the policy checks event_type.
    await this.#tx.$executeRaw`
      INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
      VALUES (${this.#newId()}::uuid, ${change.workspaceId.value}::uuid, ${CONFIG_CHANGES_TOPIC},
              ${change.eventType}, ${CONFIG_CHANGED_SCHEMA_VERSION}, ${payload}::bytea)`;
  }
}
