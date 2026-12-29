import type {
  IWorkspaceAccessRequest,
  IWorkspaceAuthorizer,
} from "../../../../../shared/interface/http/guards/workspace-access.guard.ts";
import type { IAuthorizeWorkspaceAction } from "../../../application/ports/use-cases/authorize-workspace-action.use-case.port.ts";

export class MembershipWorkspaceAuthorizer implements IWorkspaceAuthorizer {
  readonly #authorize: IAuthorizeWorkspaceAction;

  constructor(authorize: IAuthorizeWorkspaceAction) {
    this.#authorize = authorize;
  }

  async authorize(request: IWorkspaceAccessRequest): Promise<boolean> {
    await this.#authorize.execute(request);
    return true;
  }

  knownActions(): readonly string[] {
    return this.#authorize.knownActions();
  }
}
