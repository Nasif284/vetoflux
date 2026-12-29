import { DomainError } from "@vetoflux/errors";
import type { RolePermissions } from "../../domain/services/role-permissions.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceAction } from "../../domain/value-objects/workspace-action.value-object.ts";
import type { IWorkspacesTransaction } from "../ports/services/workspaces-transaction.port.ts";
import type {
  IAuthorizeWorkspaceAction,
  IAuthorizeWorkspaceActionInput,
} from "../ports/use-cases/authorize-workspace-action.use-case.port.ts";
import { WorkspacesErrors } from "../../domain/errors/workspaces.errors.ts";
import { WORKSPACE_ACTION_VALUES } from "../../../../shared/domain/enums/workspace-action.enum.ts";

export class AuthorizeWorkspaceActionUseCase implements IAuthorizeWorkspaceAction {
  readonly #transaction: IWorkspacesTransaction;
  readonly #permissions: RolePermissions;

  constructor(deps: { transaction: IWorkspacesTransaction; permissions: RolePermissions }) {
    this.#transaction = deps.transaction;
    this.#permissions = deps.permissions;
  }

  async execute(input: IAuthorizeWorkspaceActionInput): Promise<void> {
    let action: WorkspaceAction;
    try {
      action = WorkspaceAction.create(input.action);
    } catch {
      throw forbidden();
    }

    const userId = UserId.create(input.userId);
    const role = await this.#transaction.asUser(userId, (repositories) =>
      repositories.memberships.findRole(input.workspaceId, userId),
    );
    if (role === null || !this.#permissions.allows(role, action)) {
      throw forbidden();
    }
  }

  knownActions(): readonly string[] {
    return WORKSPACE_ACTION_VALUES;
  }
}

function forbidden(): DomainError {
  return WorkspacesErrors.notAllowed();
}
