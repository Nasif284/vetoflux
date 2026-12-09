import { DomainError } from "@vetoflux/errors";
import type { RolePermissions } from "../../domain/services/role-permissions.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import {
  WORKSPACE_ACTIONS,
  WorkspaceAction,
} from "../../domain/value-objects/workspace-action.value-object.ts";
import type { MembershipRepository } from "../ports/repositories/membership.repository.port.ts";

export interface AuthorizeWorkspaceActionInput {
  userId: string;
  /** The database UUID, without the `ws_` prefix. */
  workspaceId: string;
  action: string;
}

export class AuthorizeWorkspaceAction {
  readonly #memberships: MembershipRepository;
  readonly #permissions: RolePermissions;

  constructor(deps: { memberships: MembershipRepository; permissions: RolePermissions }) {
    this.#memberships = deps.memberships;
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

    const role = await this.#memberships.findRole(input.workspaceId, UserId.create(input.userId));
    // Security: one answer for "not a member" and "role not allowed", so a refusal does not
    // reveal whether the caller belongs to the workspace.
    if (role === null || !this.#permissions.allows(role, action)) {
      throw forbidden();
    }
  }

  /** Every action a route may declare with @RequireWorkspaceAction. */
  knownActions(): readonly string[] {
    return WORKSPACE_ACTIONS;
  }
}

function forbidden(): DomainError {
  return new DomainError("VF_FORBIDDEN", "Not allowed in this workspace.");
}
