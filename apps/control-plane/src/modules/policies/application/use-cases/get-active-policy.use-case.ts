import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IGetActivePolicy,
  IGetActivePolicyInput,
  GetActivePolicyResult,
} from "../ports/use-cases/get-active-policy.use-case.port.ts";

export class GetActivePolicyUseCase implements IGetActivePolicy {
  readonly #transaction: IPoliciesTransaction;

  constructor(deps: { transaction: IPoliciesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute({ workspaceId, userId }: IGetActivePolicyInput): Promise<GetActivePolicyResult> {
    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const active = await repositories.versions.findActive(workspaceId);
      if (active === null) {
        throw PoliciesErrors.noActivePolicy();
      }
      const rules = await repositories.rules.listOf(workspaceId, active.id);
      return toPolicyVersionDetail(active, RuleSet.create(rules));
    });
  }
}
