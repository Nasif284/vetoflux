import type {
  WorkspaceAccessRequest,
  WorkspaceAuthorizer,
} from "../../../../src/shared/interface/http/guards/workspace-access.guard.ts";

export class FakeWorkspaceAuthorizer implements WorkspaceAuthorizer {
  readonly received: WorkspaceAccessRequest[] = [];
  readonly #actions: readonly string[];
  readonly #grants: readonly WorkspaceAccessRequest[];

  constructor(actions: readonly string[], grants: readonly WorkspaceAccessRequest[]) {
    this.#actions = actions;
    this.#grants = grants;
  }

  authorize(request: WorkspaceAccessRequest): Promise<boolean> {
    this.received.push(request);
    // Only an exact match of user, workspace and action is a grant.
    const granted = this.#grants.some(
      (grant) =>
        grant.userId === request.userId &&
        grant.workspaceId === request.workspaceId &&
        grant.action === request.action,
    );
    return Promise.resolve(granted);
  }

  knownActions(): readonly string[] {
    return this.#actions;
  }
}
