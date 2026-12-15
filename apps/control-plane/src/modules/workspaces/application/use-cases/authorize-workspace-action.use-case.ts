import { DomainError } from "@vetoflux/errors";
import type { RolePermissions } from "../../domain/services/role-permissions.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceAction } from "../../domain/value-objects/workspace-action.value-object.ts";
import type { WorkspacesTransaction } from "../ports/services/workspaces-transaction.port.ts";
import type {
  AuthorizeWorkspaceAction,
  AuthorizeWorkspaceActionInput,
} from "../ports/use-cases/authorize-workspace-action.use-case.port.ts";
import { WorkspacesErrors } from "../../domain/errors/workspaces.errors.ts";
import { WORKSPACE_ACTION_VALUES } from "../../domain/enums/workspace-action.enum.ts";

export class AuthorizeWorkspaceActionUseCase implements AuthorizeWorkspaceAction {
  readonly #transaction: WorkspacesTransaction;
  readonly #permissions: RolePermissions;

  constructor(deps: { transaction: WorkspacesTransaction; permissions: RolePermissions }) {
    this.#transaction = deps.transaction;
    this.#permissions = deps.permissions;
  }

  /** Resolves when the action is allowed; otherwise rejects with `VF_FORBIDDEN`. */
  async execute(input: AuthorizeWorkspaceActionInput): Promise<void> {
    // Security: an unknown action denies (startup's route check should make this impossible).
    let action: WorkspaceAction;
    try {
      action = WorkspaceAction.create(input.action);
    } catch {
      throw forbidden();
    }

    // Security: read with only the caller set (`app.user_id`), so RLS shows no one else's role.
    const userId = UserId.create(input.userId);
    const role = await this.#transaction.asUser(userId, (repositories) =>
      repositories.memberships.findRole(input.workspaceId, userId),
    );
    // Security: one answer for "not a member" and "role not allowed", so membership stays hidden.
    if (role === null || !this.#permissions.allows(role, action)) {
      throw forbidden();
    }
  }

  /** Every action a route may declare with @RequireWorkspaceAction. */
  knownActions(): readonly string[] {
    return WORKSPACE_ACTION_VALUES;
  }
}

function forbidden(): DomainError {
  return WorkspacesErrors.notAllowed();
}
