import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { RuleSet } from "../../domain/services/rule-set.ts";
import { toPolicyVersionDetail } from "../mappers/policy-version-detail.mapper.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IGetPolicyVersion,
  IGetPolicyVersionInput,
  GetPolicyVersionResult,
} from "../ports/use-cases/get-policy-version.use-case.port.ts";
import { checkedVersionNo } from "./checked-version-no.ts";

export class GetPolicyVersionUseCase implements IGetPolicyVersion {
  readonly #transaction: IPoliciesTransaction;

  constructor(deps: { transaction: IPoliciesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IGetPolicyVersionInput): Promise<GetPolicyVersionResult> {
    const { workspaceId, userId } = input;
    const versionNo = checkedVersionNo(input.versionNo);
    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      const version = await repositories.versions.findByNumber(workspaceId, versionNo);
      if (version === null) {
        throw PoliciesErrors.versionNotFound();
      }
      const rules = await repositories.rules.listOf(workspaceId, version.id);
      return toPolicyVersionDetail(version, RuleSet.create(rules));
    });
  }
}
