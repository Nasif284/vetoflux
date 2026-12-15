import type { MyWorkspace } from "../../ports/repositories/membership.repository.port.ts";
import type { UserDirectory } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  GetCurrentUser,
  GetCurrentUserInput,
  GetCurrentUserResult,
} from "../../ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

// `/me` is not paged (§3.7), so read all pages; memberships are bounded by the cap and invites.
const PAGE_SIZE = 100;

export class GetCurrentUserUseCase implements GetCurrentUser {
  readonly #users: UserDirectory;
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { users: UserDirectory; transaction: WorkspacesTransaction }) {
    this.#users = deps.users;
    this.#transaction = deps.transaction;
  }

  async execute(input: GetCurrentUserInput): Promise<GetCurrentUserResult> {
    const { userId } = input;
    // Security: a valid token whose user row is gone (deleted account) is not signed in any more.
    const user = await this.#users.profileOf(userId);
    if (user === null) {
      throw WorkspacesErrors.signInAgain();
    }

    // One transaction, so every page sees the same memberships.
    const workspaces = await this.#transaction.asUser(userId, async (repositories) => {
      const all: MyWorkspace[] = [];
      for (;;) {
        const after = all.at(-1)?.workspace.id ?? null;
        const page = await repositories.memberships.listForUser(userId, {
          after,
          limit: PAGE_SIZE,
        });
        all.push(...page);
        if (page.length < PAGE_SIZE) {
          return all;
        }
      }
    });

    return { user, workspaces };
  }
}
