import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  GetDraftResult,
  IGetDraft,
  IGetDraftInput,
} from "../ports/use-cases/get-draft.use-case.port.ts";

export class GetDraftUseCase implements IGetDraft {
  readonly #transaction: IPoliciesTransaction;

  constructor(deps: { transaction: IPoliciesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute({ workspaceId, userId }: IGetDraftInput): Promise<GetDraftResult> {
    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const draft = await repositories.versions.findDraft(workspaceId);
      if (draft === null) {
        throw PoliciesErrors.draftNotFound();
      }
      const rules = await repositories.rules.listOf(workspaceId, draft.id);
      return toPolicyVersionDetail(draft, RuleSet.create(rules));
    });
  }
}
