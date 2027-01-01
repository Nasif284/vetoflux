import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IDiscardDraft,
  IDiscardDraftInput,
} from "../ports/use-cases/discard-draft.use-case.port.ts";

export class DiscardDraftUseCase implements IDiscardDraft {
  readonly #transaction: IPoliciesTransaction;
  readonly #clock: IClock;

  constructor(deps: { transaction: IPoliciesTransaction; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute({ workspaceId, userId, ip }: IDiscardDraftInput): Promise<void> {
    await this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const draft = await repositories.versions.findDraftForUpdate(workspaceId);
      if (draft === null) {
        throw PoliciesErrors.draftNotFound();
      }
      const now = this.#clock.now();
      draft.discard(now);
      await repositories.versions.updateDraft(draft);
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.DRAFT_DISCARDED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: draft.id.value,
        entityNameAtEvent: draft.versionNo.label,
        actorUserId: userId,
        actorIp: ip,
        changedFields: [],
        summary: "Policy draft discarded.",
        occurredAt: now,
        configVersion: 0n,
        policyVersionNo: draft.versionNo.value,
      });
    });
  }
}
