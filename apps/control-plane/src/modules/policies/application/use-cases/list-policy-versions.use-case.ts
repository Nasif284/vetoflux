import { Pagination } from "../../../../shared/domain/value-objects/pagination.value-object.ts";
import { toPolicyVersionSummary } from "../mappers/policy-version-summary.mapper.ts";
import type { IPoliciesTransaction } from "../ports/services/policies-transaction.port.ts";
import type {
  IListPolicyVersions,
  IListPolicyVersionsInput,
  IListPolicyVersionsResult,
} from "../ports/use-cases/list-policy-versions.use-case.port.ts";

export class ListPolicyVersionsUseCase implements IListPolicyVersions {
  readonly #transaction: IPoliciesTransaction;

  constructor(deps: { transaction: IPoliciesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IListPolicyVersionsInput): Promise<IListPolicyVersionsResult> {
    const { workspaceId, userId } = input;
    const pagination = Pagination.create(input.page, input.limit);
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      ({ versions }) => versions.listPage(workspaceId, pagination),
    );
    return {
      items: items.map(toPolicyVersionSummary),
      ...pagination.pageInfo(totalItems),
    };
  }
}
