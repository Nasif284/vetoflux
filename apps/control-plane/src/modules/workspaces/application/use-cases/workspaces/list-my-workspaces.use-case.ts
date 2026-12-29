import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IListMyWorkspaces,
  IListMyWorkspacesInput,
  IListMyWorkspacesResult,
} from "../../ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";

export class ListMyWorkspacesUseCase implements IListMyWorkspaces {
  readonly #transaction: IWorkspacesTransaction;

  constructor(deps: { transaction: IWorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IListMyWorkspacesInput): Promise<IListMyWorkspacesResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { items, totalItems } = await this.#transaction.asUser(input.userId, (repositories) =>
      repositories.memberships.listForUser(input.userId, pagination),
    );
    return { items, ...pagination.pageInfo(totalItems) };
  }
}
