import { ErrorRules } from "@vetoflux/errors";
import { PolicyRule } from "../../domain/entities/policy-rule.entity.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IRuleTemplateRepository } from "../ports/repositories/rule-template.repository.port.ts";
import type { IClock } from "../ports/services/clock.port.ts";
import type { IIdGenerator } from "../ports/services/id-generator.port.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IUpdateDraft,
  IUpdateDraftInput,
  UpdateDraftResult,
} from "../ports/use-cases/update-draft.use-case.port.ts";

export class UpdateDraftUseCase implements IUpdateDraft {
  readonly #transaction: IPoliciesTransaction;
  readonly #ids: IIdGenerator;
  readonly #clock: IClock;

  constructor(deps: { transaction: IPoliciesTransaction; ids: IIdGenerator; clock: IClock }) {
    this.#transaction = deps.transaction;
    this.#ids = deps.ids;
    this.#clock = deps.clock;
  }

  async execute(input: IUpdateDraftInput): Promise<UpdateDraftResult> {
    const { workspaceId, userId } = input;
    const requested = input.rules.map((rule, index) =>
      PolicyRule.create({ ...rule, id: this.#ids.newId() }, `rules.${String(index)}`),
    );
    const rules = RuleSet.create(requested);

    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const draft = await repositories.versions.findDraftForUpdate(workspaceId);
      if (draft === null) {
        throw PoliciesErrors.draftNotFound();
      }
      draft.assertVersion(input.version);
      await this.#assertTemplatesExist(repositories.templates, requested);
      const stored = RuleSet.create(await repositories.rules.listOf(workspaceId, draft.id));
      if (rules.equals(stored)) {
        return toPolicyVersionDetail(draft, stored);
      }
      draft.recordEdit(this.#clock.now());
      // The database refuses new rules while the old bundle is stored, so the draft is saved first.
      await repositories.versions.updateDraft(draft);
      await repositories.rules.replaceAll(workspaceId, draft.id, rules.rules);
      return toPolicyVersionDetail(draft, rules);
    });
  }

  async #assertTemplatesExist(
    templates: IRuleTemplateRepository,
    requested: readonly PolicyRule[],
  ): Promise<void> {
    const used = requested.flatMap(({ templateId }) => (templateId === null ? [] : [templateId]));
    if (used.length === 0) {
      return;
    }
    const unknown = new Set((await templates.findUnknown(used)).map((id) => id.value));
    const index = requested.findIndex(
      ({ templateId }) => templateId !== null && unknown.has(templateId.value),
    );
    if (index !== -1) {
      throw PoliciesErrors.ruleInvalid(`rules.${String(index)}.templateId`, ErrorRules.NOT_ALLOWED);
    }
  }
}
