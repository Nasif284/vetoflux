import type {
  WorkspaceAccessRequest,
  WorkspaceAuthorizer,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import type { AuthorizeWorkspaceAction } from "../../../application/ports/use-cases/authorize-workspace-action.use-case.port.ts";

/** Lets the global WorkspaceAccessGuard check workspace actions with AuthorizeWorkspaceAction. */
export class MembershipWorkspaceAuthorizer implements WorkspaceAuthorizer {
  readonly #authorize: AuthorizeWorkspaceAction;

  constructor(authorize: AuthorizeWorkspaceAction) {
    this.#authorize = authorize;
  }

  async authorize(request: WorkspaceAccessRequest): Promise<boolean> {
    // Security: every rejection becomes VF_FORBIDDEN, so no path returns true by accident.
    await this.#authorize.execute(request);
    return true;
  }

  knownActions(): readonly string[] {
    return this.#authorize.knownActions();
  }
}
