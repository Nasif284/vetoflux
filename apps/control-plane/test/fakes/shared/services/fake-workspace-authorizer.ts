import type {
  IWorkspaceAccessRequest,
  IWorkspaceAuthorizer,
} from "../../../../src/shared/interface/http/guards/workspace-access.guard.ts";

export class FakeWorkspaceAuthorizer implements IWorkspaceAuthorizer {
  readonly received: IWorkspaceAccessRequest[] = [];
  readonly #actions: readonly string[];
  readonly #grants: readonly IWorkspaceAccessRequest[];

  constructor(actions: readonly string[], grants: readonly IWorkspaceAccessRequest[]) {
    this.#actions = actions;
    this.#grants = grants;
  }

  authorize(request: IWorkspaceAccessRequest): Promise<boolean> {
    this.received.push(request);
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
