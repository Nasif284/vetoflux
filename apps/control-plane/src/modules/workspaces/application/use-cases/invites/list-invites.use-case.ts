import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { Clock } from "../../ports/services/clock.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListInvites,
  ListInvitesInput,
  ListInvitesResult,
} from "../../ports/use-cases/invites/list-invites.use-case.port.ts";
import { toListedInvite } from "../../mappers/listed-invite.mapper.ts";

export class ListInvitesUseCase implements ListInvites {
  readonly #transaction: WorkspacesTransaction;
  readonly #clock: Clock;

  constructor(deps: { transaction: WorkspacesTransaction; clock: Clock }) {
    this.#transaction = deps.transaction;
    this.#clock = deps.clock;
  }

  async execute(input: ListInvitesInput): Promise<ListInvitesResult> {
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
