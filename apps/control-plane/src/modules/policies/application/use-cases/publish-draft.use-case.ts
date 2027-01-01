import { ErrorCodes, isDomainError, type ErrorCode } from "@vetoflux/errors";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { ChangeNote } from "../../domain/value-objects/change-note.value-object.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IPublicationReport,
  IPublicationReporter,
} from "../ports/services/publication-reporter.port.ts";
import type {
  IPublishDraft,
  IPublishDraftInput,
  PublishDraftResult,
} from "../ports/use-cases/publish-draft.use-case.port.ts";

export interface IPublishDraftDeps {
  transaction: IPoliciesTransaction;
  reporter: IPublicationReporter;
  clock: IClock;
}

type Progress = Pick<IPublicationReport, "versionNo" | "ruleCount">;

export class PublishDraftUseCase implements IPublishDraft {
  readonly #deps: IPublishDraftDeps;

  constructor(deps: IPublishDraftDeps) {
    this.#deps = deps;
  }

  async execute(input: IPublishDraftInput): Promise<PublishDraftResult> {
    const startedAt = this.#deps.clock.now();
    const progress: Progress = { versionNo: null, ruleCount: null };
    let errorCode: ErrorCode | null = null;
    try {
      return await this.#publish(input, progress);
    } catch (error) {
      errorCode = isDomainError(error) ? error.code : ErrorCodes.INTERNAL;
      throw error;
    } finally {
      this.#deps.reporter.report({
        requestId: input.requestId,
        workspaceId: input.workspaceId.value,
        ...progress,
        durationMs: this.#deps.clock.now().getTime() - startedAt.getTime(),
        errorCode,
      });
    }
  }

  async #publish(input: IPublishDraftInput, progress: Progress): Promise<PublishDraftResult> {
    const { workspaceId, userId } = input;
    const changeNote = ChangeNote.create(input.changeNote);

    // Lock order: version rows, then the workspace row, then the outbox, as everywhere in S4.
    return this.#deps.transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const draft = await repositories.versions.findDraftForUpdate(workspaceId);
      if (draft === null) {
        throw PoliciesErrors.draftNotFound();
      }
      progress.versionNo = draft.versionNo.value;
      // Security: only the edit the person reviewed may go live.
      draft.assertVersion(input.version);
      const now = this.#deps.clock.now();
      draft.publish({ changeNote, publishedBy: userId, now });
      const rules = RuleSet.create(await repositories.rules.listOf(workspaceId, draft.id));
      progress.ruleCount = rules.rules.filter((rule) => rule.isEnabled).length;

      await repositories.versions.supersedePublished(workspaceId);
      await repositories.versions.publishDraft(draft);
      await repositories.activePolicies.activate(draft.id);
      const configVersion = await repositories.configPublications.request(
        ConfigPublicationReasons.POLICY_PUBLISHED,
      );
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.PUBLISHED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: draft.id.value,
        entityNameAtEvent: draft.versionNo.label,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Policy published.",
        occurredAt: now,
        configVersion,
        policyVersionNo: draft.versionNo.value,
      });
      return toPolicyVersionDetail(draft, rules);
    });
  }
}
