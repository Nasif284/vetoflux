import { DomainError } from "@vetoflux/errors";
import type { IMembershipRepository } from "../../../application/ports/repositories/membership.repository.port.ts";
import type {
  IUserRepositories,
  IWorkspacesTransaction,
} from "../../../application/ports/services/workspaces-transaction.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

export class MembershipsOnlyTransaction implements IWorkspacesTransaction {
  readonly #memberships: IMembershipRepository;

  constructor(memberships: IMembershipRepository) {
    this.#memberships = memberships;
  }

  asUser<T>(_userId: UserId, work: (repositories: IUserRepositories) => Promise<T>): Promise<T> {
    return work({
      memberships: this.#memberships,
      myInvites: {
        list: () => Promise.reject(unsupported()),
        tokenHashFor: () => Promise.reject(unsupported()),
      },
    });
  }

  asWorkspace: IWorkspacesTransaction["asWorkspace"] = () => Promise.reject(unsupported());

  asNewWorkspace: IWorkspacesTransaction["asNewWorkspace"] = () => Promise.reject(unsupported());

  asInviteToken: IWorkspacesTransaction["asInviteToken"] = () => Promise.reject(unsupported());

  asInviteTokenHolder: IWorkspacesTransaction["asInviteTokenHolder"] = () =>
    Promise.reject(unsupported());

  withinInviteSignUp: IWorkspacesTransaction["withinInviteSignUp"] = () =>
    Promise.reject(unsupported());
}

function unsupported(): DomainError {
  return WorkspacesErrors.overrideReadsMembershipsOnly();
}
