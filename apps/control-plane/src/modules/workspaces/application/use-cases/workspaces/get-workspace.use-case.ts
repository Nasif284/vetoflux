import { DomainError } from "@vetoflux/errors";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";
import type {
  GetWorkspace,
  GetWorkspaceInput,
  GetWorkspaceResult,
} from "../../ports/use-cases/workspaces/get-workspace.use-case.port.ts";

export class GetWorkspaceUseCase implements GetWorkspace {
  readonly #transaction: WorkspacesTransaction;

  constructor(deps: { transaction: WorkspacesTransaction }) {
    this.#transaction = deps.transaction;
  }

  execute(input: GetWorkspaceInput): Promise<GetWorkspaceResult> {
    const { workspaceId, userId } = input;
    return this.#transaction.asWorkspace({ workspaceId, userId }, async (repositories) => {
      // The guard has already checked the role; a missing row means it changed since (a race).
      const workspace = await repositories.workspaces.findById(workspaceId);
      if (workspace === null) {
        throw new DomainError("VF_NOT_FOUND", "Workspace not found.");
      }
      // Security: the role is read again, so a member removed meanwhile fails closed.
      const role = await repositories.memberships.findRole(workspaceId.value, userId);
      if (role === null) {
        throw new DomainError("VF_FORBIDDEN", "Not allowed in this workspace.");
      }
      return { workspace, role };
    });
  }
}
