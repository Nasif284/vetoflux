import type { WorkspaceAuthorizer } from "../../../../src/shared/interface/http/guards/workspace-access.guard.ts";

/** An authorizer that crashes with a plain Error; it knows the given actions. */
export class ThrowingWorkspaceAuthorizer implements WorkspaceAuthorizer {
  readonly #actions: readonly string[];

  constructor(actions: readonly string[]) {
    this.#actions = actions;
  }

  authorize(): Promise<boolean> {
    return Promise.reject(new Error("role store down: password=hunter2"));
  }

  knownActions(): readonly string[] {
    return this.#actions;
  }
}
