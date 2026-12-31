import { writeConfigChange } from "../../../../shared/infrastructure/prisma/config-change-outbox-writer.ts";
import type { TransactionClient } from "../../../../shared/infrastructure/prisma/rls-context.ts";
import type {
  IConfigChange,
  IConfigChangeOutboxRepository,
} from "../../application/ports/repositories/config-change-outbox.repository.port.ts";

export interface IConfigChangeOutboxSettings {
  newId: () => string;
}

export class PrismaConfigChangeOutboxRepository implements IConfigChangeOutboxRepository {
  readonly #tx: TransactionClient;
  readonly #newId: () => string;

  constructor(tx: TransactionClient, settings: IConfigChangeOutboxSettings) {
    this.#tx = tx;
    this.#newId = settings.newId;
  }

  async record(change: IConfigChange): Promise<void> {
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
      policyVersionNo: change.policyVersionNo,
    });
  }
}
