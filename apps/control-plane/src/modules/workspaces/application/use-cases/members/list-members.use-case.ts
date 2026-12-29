import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IListMembers,
  IListMembersInput,
  IListMembersResult,
} from "../../ports/use-cases/members/list-members.use-case.port.ts";

export class ListMembersUseCase implements IListMembers {
  readonly #transaction: IWorkspacesTransaction;

  constructor(deps: { transaction: IWorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IListMembersInput): Promise<IListMembersResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { workspaceId, userId } = input;
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      (repositories) => repositories.memberProfiles.list(workspaceId, pagination),
    );
    return { items, ...pagination.pageInfo(totalItems) };
  }
}
