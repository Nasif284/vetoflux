import {
  CONFIG_CHANGED_SCHEMA_VERSION,
  CONFIG_CHANGES_TOPIC,
  encodeConfigChanged,
} from "@vetoflux/events";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  ConfigChange,
  ConfigChangeOutboxRepository,
} from "../../application/ports/repositories/config-change-outbox.repository.port.ts";

export interface ConfigChangeOutboxSettings {
  newId: () => string;
}

export class PrismaConfigChangeOutboxRepository implements ConfigChangeOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: ConfigChangeOutboxSettings) {
    this.#tx = tx;
    this.#newId = settings.newId;
  }

  async record(change: ConfigChange): Promise<void> {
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

    await this.#tx.$executeRaw`
      INSERT INTO outbox_events (id, workspace_id, topic, event_type, schema_version, payload)
      VALUES (${this.#newId()}::uuid, ${change.workspaceId.value}::uuid, ${CONFIG_CHANGES_TOPIC},
              ${change.eventType}, ${CONFIG_CHANGED_SCHEMA_VERSION}, ${payload}::bytea)`;
  }
}
