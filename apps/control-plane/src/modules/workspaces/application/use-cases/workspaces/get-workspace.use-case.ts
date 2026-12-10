import { DomainError } from "@vetoflux/errors";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { Workspace } from "../../../domain/entities/workspace.entity.ts";
import type { Role } from "../../../domain/value-objects/role.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import type { WorkspacesTransaction } from "../../ports/services/workspaces-transaction.port.ts";

export interface GetWorkspaceInput {
  /** Already checked by the workspace guard. */
  workspaceId: WorkspaceId;
  userId: UserId;
}

export interface GetWorkspaceResult {
  workspace: Workspace;
  /** The caller's role, shown as `my_role`. */
  role: Role;
}

export class GetWorkspace {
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
      // Security: the role is read again rather than trusted from the guard, so a member removed
      // in the meantime fails closed instead of seeing the workspace.
      const role = await repositories.memberships.findRole(workspaceId.value, userId);
      if (role === null) {
        throw new DomainError("VF_FORBIDDEN", "Not allowed in this workspace.");
      }
      return { workspace, role };
    });
  }
}
