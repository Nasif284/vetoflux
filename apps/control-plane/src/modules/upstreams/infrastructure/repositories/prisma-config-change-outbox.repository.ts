import { writeConfigChange } from "../../../../shared/infrastructure/prisma/config-change-outbox-writer.ts";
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
    await writeConfigChange(this.#tx, {
      id: this.#newId(),
      workspaceId: change.workspaceId.value,
      eventType: change.eventType,
      entityType: change.entityType,
      entityId: change.entityId,
      entityNameAtEvent: change.entityNameAtEvent,
      actorUserId: change.actorUserId?.value ?? null,
      actorIp: change.actorIp,
      changedFields: change.changedFields,
      summary: change.summary,
      configVersion: change.configVersion,
    });
  }
}
