import { DomainError } from "@vetoflux/errors";
import type { MembershipRepository } from "../../application/ports/repositories/membership.repository.port.ts";
import type {
  UserRepositories,
  WorkspacesTransaction,
} from "../../application/ports/services/workspaces-transaction.port.ts";
import type { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";

/**
 * Test override for the authorizer only (`WorkspacesModule.register({ identity, memberships })`):
 * `asUser` hands `work` the given repository. Every other mode refuses, because it would need
 * repositories this override does not have.
 */
export class MembershipsOnlyTransaction implements WorkspacesTransaction {
  readonly #memberships: MembershipRepository;

  constructor(memberships: MembershipRepository) {
    this.#memberships = memberships;
  }

  asUser<T>(_userId: UserId, work: (repositories: UserRepositories) => Promise<T>): Promise<T> {
    return work({ memberships: this.#memberships });
  }

  // The port's type supplies the parameters, which these refusals ignore.
  asWorkspace: WorkspacesTransaction["asWorkspace"] = () => Promise.reject(unsupported());

  asNewWorkspace: WorkspacesTransaction["asNewWorkspace"] = () => Promise.reject(unsupported());

  asInviteToken: WorkspacesTransaction["asInviteToken"] = () => Promise.reject(unsupported());
}

function unsupported(): DomainError {
  return new DomainError("VF_INTERNAL", "This test override only reads memberships.");
}
