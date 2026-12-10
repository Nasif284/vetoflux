import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { MyWorkspace } from "../../ports/repositories/membership.repository.port.ts";
import type { UserDirectory, UserProfile } from "../../ports/services/user-directory.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface GetCurrentUserInput {
  userId: UserId;
}

export interface GetCurrentUserResult {
  user: UserProfile;
  /** Every active workspace the user belongs to, with the user's role, by workspace id. */
  workspaces: MyWorkspace[];
}

// `/me` is not paged on the wire (spec §3.7), so memberships are read page by page until the end.
// A user only gains memberships by creating a workspace (capped, Q11) or accepting an invite.
const PAGE_SIZE = 100;

export class GetCurrentUser {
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
      throw new DomainError("VF_UNAUTHENTICATED", "Sign in again.");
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
