import { WorkspacesErrors } from "../errors/workspaces.errors.ts";
import {
  WORKSPACE_ACTION_VALUES,
  type WorkspaceActionName,
} from "../enums/workspace-action.enum.ts";

// An array lookup, not `raw in someObject`, so names like "__proto__" are never accepted.
function isWorkspaceActionName(raw: string): raw is WorkspaceActionName {
  return (WORKSPACE_ACTION_VALUES as readonly string[]).includes(raw);
}

export class WorkspaceAction {
  readonly value: WorkspaceActionName;

  private constructor(value: WorkspaceActionName) {
    this.value = value;
  }

  static create(raw: string): WorkspaceAction {
    if (!isWorkspaceActionName(raw)) {
      throw WorkspacesErrors.workspaceActionUnknown();
    }
    return new WorkspaceAction(raw);
  }

  equals(other: WorkspaceAction): boolean {
    return this.value === other.value;
  }
}
