import type {
  WorkspaceAccessRequest,
  WorkspaceAuthorizer,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import type { AuthorizeWorkspaceAction } from "../../../application/use-cases/authorize-workspace-action.use-case.ts";

/** Lets the global WorkspaceAccessGuard check workspace actions with AuthorizeWorkspaceAction. */
export class MembershipWorkspaceAuthorizer implements WorkspaceAuthorizer {
  readonly #authorize: AuthorizeWorkspaceAction;

  constructor(authorize: AuthorizeWorkspaceAction) {
    this.#authorize = authorize;
  }

  async authorize(request: WorkspaceAccessRequest): Promise<boolean> {
    // Security: the use case resolves only when allowed and rejects otherwise; the guard turns
    // every rejection into VF_FORBIDDEN, so no path here returns true by accident.
    await this.#authorize.execute(request);
    return true;
  }

  knownActions(): readonly string[] {
    return this.#authorize.knownActions();
  }
}
