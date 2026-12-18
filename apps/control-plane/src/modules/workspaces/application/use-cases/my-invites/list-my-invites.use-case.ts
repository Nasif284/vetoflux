import { PlainTextName } from "../../../../../shared/domain/value-objects/plain-text-name.value-object.ts";
import { Pagination } from "../../../domain/value-objects/pagination.value-object.ts";
import type { MyInvite } from "../../ports/repositories/my-invite.repository.port.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  ListMyInvites,
  ListMyInvitesInput,
  ListMyInvitesResult,
} from "../../ports/use-cases/my-invites/list-my-invites.use-case.port.ts";

// Security: these names were chosen by other people and are shown outside their workspace.
function withCleanNames(invite: MyInvite): MyInvite {
  return {
    ...invite,
    workspaceName: PlainTextName.clean(invite.workspaceName),
    inviterDisplayName:
      invite.inviterDisplayName === null ? null : PlainTextName.clean(invite.inviterDisplayName),
  };
}

export class ListMyInvitesUseCase implements ListMyInvites {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: ListMyInvitesInput): Promise<ListMyInvitesResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { items, totalItems } = await this.#transaction.asUser(input.userId, (repositories) =>
      repositories.myInvites.list(pagination),
    );
    return { items: items.map(withCleanNames), ...pagination.pageInfo(totalItems) };
  }
}
