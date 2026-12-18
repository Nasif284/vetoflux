import { DomainError } from "@vetoflux/errors";
import type { MembershipRepository } from "../../../application/ports/repositories/membership.repository.port.ts";
import type {
  UserRepositories,
  WorkspacesTransaction,
} from "../../../application/ports/services/workspaces-transaction.port.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";

export class MembershipsOnlyTransaction implements WorkspacesTransaction {
  readonly #memberships: MembershipRepository;

  constructor(memberships: MembershipRepository) {
    this.#memberships = memberships;
  }

  asUser<T>(_userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    return work({
      memberships: this.#memberships,
      myInvites: {
        list: () => Promise.reject(unsupported()),
        tokenHashFor: () => Promise.reject(unsupported()),
      },
    });
  }

  asWorkspace: WorkspacesTransaction["asWorkspace"] = () => Promise.reject(unsupported());

  asNewWorkspace: WorkspacesTransaction["asNewWorkspace"] = () => Promise.reject(unsupported());

  asInviteToken: WorkspacesTransaction["asInviteToken"] = () => Promise.reject(unsupported());

  asInviteTokenHolder: WorkspacesTransaction["asInviteTokenHolder"] = () =>
    Promise.reject(unsupported());

  withinInviteSignUp: WorkspacesTransaction["withinInviteSignUp"] = () =>
    Promise.reject(unsupported());
}

function unsupported(): DomainError {
  return WorkspacesErrors.overrideReadsMembershipsOnly();
}
