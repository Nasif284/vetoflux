import type { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { PolicyVersionId } from "../../domain/value-objects/policy-version-id.value-object.ts";
import { PolicyVersionNo } from "../../domain/value-objects/policy-version-no.value-object.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type {
  IPoliciesTransaction,
  IPolicyRepositories,
} from "../ports/services/policies-transaction.port.ts";
import type {
  CreateDraftResult,
  ICreateDraft,
  ICreateDraftInput,
} from "../ports/use-cases/create-draft.use-case.port.ts";

function checkedVersionNo(raw: number): PolicyVersionNo {
  try {
    return PolicyVersionNo.create(raw);
  } catch {
    throw PoliciesErrors.versionNotFound();
  }
}

function found(version: PolicyVersion | null): PolicyVersion {
  if (version === null) {
    throw PoliciesErrors.versionNotFound();
  }
  return version;
}

export class CreateDraftUseCase implements ICreateDraft {
  readonly #transaction: IPoliciesTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: { transaction: IPoliciesTransaction; ids: IIdGenerator; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: ICreateDraftInput): Promise<CreateDraftResult> {
    const { workspaceId, userId } = input;
    const fromVersionNo =
      input.fromVersionNo === undefined ? null : checkedVersionNo(input.fromVersionNo);
    const id = PolicyVersionId.create(this.#ids.newId());
    const now = this.#clock.now();

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // Security: the insert waits for a running publish, so the copy is never of a replaced version.
      const draft = await repositories.versions.insertDraft({
        id,
        workspaceId,
        createdBy: userId,
        now,
      });
      const source = await this.#findSource(repositories, workspaceId, fromVersionNo);
      const rules =
        source === null
          ? RuleSet.create([])
          : await this.#copyRules(repositories, workspaceId, draft, source);
      await repositories.configChanges.record({
        workspaceId,
        eventType: ConfigChangeEventTypes.DRAFT_CREATED,
        entityType: ConfigChangeEntityTypes.POLICY,
        entityId: draft.id.value,
        entityNameAtEvent: draft.versionNo.label,
        actorUserId: userId,
        actorIp: input.ip,
        changedFields: [],
        summary: "Policy draft created.",
        occurredAt: now,
        configVersion: 0n,
        policyVersionNo: draft.versionNo.value,
      });
      return toPolicyVersionDetail(draft, rules);
    });
  }

  async #findSource(
    { versions, activePolicies }: IPolicyRepositories,
    workspaceId: WorkspaceId,
    fromVersionNo: PolicyVersionNo | null,
  ): Promise<PolicyVersion | null> {
    if (fromVersionNo !== null) {
      return found(await versions.findByNumber(workspaceId, fromVersionNo));
    }
    const activeId = await activePolicies.findActiveVersionId(workspaceId);
    return activeId === null ? null : found(await versions.findById(workspaceId, activeId));
  }

  async #copyRules(
    { versions, rules }: IPolicyRepositories,
    workspaceId: WorkspaceId,
    draft: PolicyVersion,
    source: PolicyVersion,
  ): Promise<RuleSet> {
    draft.basedOnVersion(source);
    const originals = await rules.listOf(workspaceId, source.id);
    const copies = RuleSet.create(originals.map((rule) => rule.copyAs(this.#ids.newId())));
    await versions.updateDraft(draft);
    await rules.replaceAll(workspaceId, draft.id, copies.rules);
    return copies;
  }
}
