import { DomainError } from "@vetoflux/errors";
import { isAllowed, isRole, type Role, type WorkspaceAction } from "../../domain/role.ts";
import type { MembershipReader } from "../ports/membership-reader.ts";
import type { SecurityEventLog } from "../ports/security-event-log.ts";

export interface AuthorizeWorkspaceActionInput {
  /** The signed-in user, from the access token. */
  userId: string;
  workspaceId: string;
  action: WorkspaceAction;
}

/**
 * Checks that the user may do `action` in the workspace, using the role matrix (api.md Roles).
 *
 * The role is read on every call, with no cache, so a role change applies at once (spec Q13).
 * A non-member, a member whose role does not allow the action, and a member with a role this
 * code does not know all get the same VF_FORBIDDEN and message (developer's Q13 decision,
 * 4 Dec 2026), so the response does not say which case it was.
 */
export class AuthorizeWorkspaceAction {
  readonly #memberships: MembershipReader;
  readonly #events: SecurityEventLog;

  constructor(deps: { memberships: MembershipReader; events: SecurityEventLog }) {
    this.#memberships = deps.memberships;
    this.#events = deps.events;
  }

  async execute(input: AuthorizeWorkspaceActionInput): Promise<{ role: Role }> {
    // If the lookup throws, the error goes up unchanged: never allowed (fail closed).
    const role = await this.#memberships.findRole(input.userId, input.workspaceId);
    if (role === null) {
      throw forbidden();
    }

    if (!isRole(role)) {
      // A stored role the matrix does not know is a data or code bug: deny, and tell operators.
      this.#events.unknownRoleDenied({ userId: input.userId, workspaceId: input.workspaceId });
      throw forbidden();
    }

    if (!isAllowed(role, input.action)) {
      throw forbidden();
    }
    return { role };
  }
}

function forbidden(): DomainError {
  return new DomainError("VF_FORBIDDEN", "not allowed in this workspace");
}
