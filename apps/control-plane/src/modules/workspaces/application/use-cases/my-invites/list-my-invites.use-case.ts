import { Pagination } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { IWorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  IListMyInvites,
  IListMyInvitesInput,
  IListMyInvitesResult,
} from "../../ports/use-cases/my-invites/list-my-invites.use-case.port.ts";
import { toListedMyInvite } from "../../mappers/listed-my-invite.mapper.ts";

export class ListMyInvitesUseCase implements IListMyInvites {
  readonly #transaction: IWorkspacesTransaction;

  constructor(deps: { transaction: IWorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  async execute(input: IListMyInvitesInput): Promise<IListMyInvitesResult> {
    const pagination = Pagination.create(input.page, input.limit);

    const { items, totalItems } = await this.#transaction.asUser(input.userId, (repositories) =>
      repositories.myInvites.list(pagination),
    );
    return { items: items.map(toListedMyInvite), ...pagination.pageInfo(totalItems) };
  }
}
