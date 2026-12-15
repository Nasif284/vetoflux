import type { Invite } from "../../../domain/entities/invite.entity.ts";
import { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListedInvite,
  ListInvites,
  ListInvitesInput,
  ListInvitesResult,
} from "../../ports/use-cases/invites/list-invites.use-case.port.ts";

// Security: fields are copied one by one, so the token hash never leaves the use case.
function toListedInvite(invite: Invite, now: Date): ListedInvite {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt,
    expired: invite.isExpiredAt(now),
    createdAt: invite.createdAt,
    createdBy: invite.createdBy,
  };
}

export class ListInvitesUseCase implements ListInvites {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ListInvitesInput): Promise<ListInvitesResult> {
    // Checked before any I/O.
    const pagination = Pagination.create(input.page, input.limit);

    const { workspaceId, userId } = input;
    const page = await this.#transaction.asWorkspace({ workspaceId, userId }, (repositories) =>
      repositories.invites.listOpen(workspaceId, pagination),
    );

    const now = this.#clock.now();
    return {
      items: page.items.map((invite) => toListedInvite(invite, now)),
      ...pagination.pageInfo(page.totalItems),
    };
  }
}
