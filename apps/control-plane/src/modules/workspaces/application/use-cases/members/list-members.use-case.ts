import { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListMembers,
  ListMembersInput,
  ListMembersResult,
} from "../../ports/use-cases/members/list-members.use-case.port.ts";

export class ListMembersUseCase implements ListMembers {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMembersInput): Promise<ListMembersResult> {
    // Checked before any I/O.
    const pagination = Pagination.create(input.page, input.limit);

    // Security: scoped by workspace and caller (Q12).
    const { workspaceId, userId } = input;
    const { items, totalItems } = await this.#transaction.asWorkspace(
      { workspaceId, userId },
      (repositories) => repositories.memberProfiles.list(workspaceId, pagination),
    );
    return { items, ...pagination.pageInfo(totalItems) };
  }
}
