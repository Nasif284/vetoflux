import { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListMyWorkspaces,
  ListMyWorkspacesInput,
  ListMyWorkspacesResult,
} from "../../ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";

export class ListMyWorkspacesUseCase implements ListMyWorkspaces {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMyWorkspacesInput): Promise<ListMyWorkspacesResult> {
    // Checked before any I/O.
    const pagination = Pagination.create(input.page, input.limit);

    // RLS already limits rows to this user.
    const { items, totalItems } = await this.#transaction.asUser(input.userId, (repositories) =>
      repositories.memberships.listForUser(input.userId, pagination),
    );
    return { items, ...pagination.pageInfo(totalItems) };
  }
}
