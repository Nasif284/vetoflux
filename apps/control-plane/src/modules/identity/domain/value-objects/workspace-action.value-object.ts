import { DomainError } from "@vetoflux/errors";

export const WORKSPACE_ACTIONS = [
  "read",
  "decide_approvals",
  "manage_agents",
  "manage_policies",
  "manage_workspace",
  "manage_members",
  "start_audit_jobs",
  "archive_workspace",
] as const;

export type WorkspaceActionName = (typeof WORKSPACE_ACTIONS)[number];

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isWorkspaceActionName(raw: string): raw is WorkspaceActionName {
  return (WORKSPACE_ACTIONS as readonly string[]).includes(raw);
}

export class WorkspaceAction {
  readonly value: WorkspaceActionName;

  private constructor(value: WorkspaceActionName) {
    this.value = value;
  }

  static create(raw: string): WorkspaceAction {
    if (!isWorkspaceActionName(raw)) {
      throw new DomainError("VF_VALIDATION_FAILED", "Unknown workspace action.", {
        details: [{ field: "action", rule: "one_of" }],
      });
    }
    return new WorkspaceAction(raw);
  }

  equals(other: WorkspaceAction): boolean {
    return this.value === other.value;
  }
}
