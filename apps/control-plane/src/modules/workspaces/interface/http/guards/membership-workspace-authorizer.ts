import type {
  WorkspaceAccessRequest,
  WorkspaceAuthorizer,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import type { AuthorizeWorkspaceAction } from "../../../application/ports/use-cases/authorize-workspace-action.use-case.port.ts";

export class MembershipWorkspaceAuthorizer implements WorkspaceAuthorizer {
  readonly #authorize: AuthorizeWorkspaceAction;

  constructor(authorize: AuthorizeWorkspaceAction) {
    this.#authorize = authorize;
  }

  async authorize(request: WorkspaceAccessRequest): Promise<boolean> {
    await this.#authorize.execute(request);
    return true;
  }

  knownActions(): readonly string[] {
    return this.#authorize.knownActions();
  }
}
