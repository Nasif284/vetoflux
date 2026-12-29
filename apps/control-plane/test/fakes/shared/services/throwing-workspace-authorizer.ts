import type { IWorkspaceAuthorizer } from "../../../../src/shared/interface/http/guards/workspace-access.guard.ts";

export class ThrowingWorkspaceAuthorizer implements IWorkspaceAuthorizer {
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
