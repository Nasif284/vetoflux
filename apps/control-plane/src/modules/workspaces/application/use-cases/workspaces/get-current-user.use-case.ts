import type { IMyWorkspace } from "../../ports/repositories/membership.repository.port.ts";
import type { IUserDirectory } from "../../ports/services/user-directory.port.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IGetCurrentUser,
  IGetCurrentUserInput,
  IGetCurrentUserResult,
} from "../../ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";

const PAGE_SIZE = 100;

export class GetCurrentUserUseCase implements IGetCurrentUser {
  readonly #users: IUserDirectory;
  readonly #transaction: IWorkspacesTransaction;

  constructor(deps: { users: IUserDirectory; transaction: IWorkspacesTransaction }) {
    this.#users = deps.users;
    this.#transaction = deps.transaction;
  }

  async execute(input: IGetCurrentUserInput): Promise<IGetCurrentUserResult> {
    const { userId } = input;
    const user = await this.#users.profileOf(userId);
    if (user === null) {
      throw WorkspacesErrors.signInAgain();
    }

    const workspaces = await this.#transaction.asUser(userId, async (repositories) => {
      const all: IMyWorkspace[] = [];
      for (let page = 1; ; page += 1) {
        const pagination = Pagination.create(page, PAGE_SIZE);
        const { items, totalItems } = await repositories.memberships.listForUser(
          userId,
          pagination,
        );
        all.push(...items);
        if (items.length < PAGE_SIZE || page >= pagination.totalPages(totalItems)) {
          return all;
        }
      }
    });

    return { user, workspaces };
  }
}
