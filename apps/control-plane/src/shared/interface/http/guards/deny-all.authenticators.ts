import type { IPrincipal, IRequestAuthenticator } from "./authentication.guard.ts";
import type { IWorkspaceAuthorizer } from "./workspace-access.guard.ts";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

export class DenyAllRequestAuthenticator implements IRequestAuthenticator {
  authenticate(): Promise<IPrincipal> {
    return Promise.reject(SharedErrors.authenticationRequired());
  }
}

export class DenyAllWorkspaceAuthorizer implements IWorkspaceAuthorizer {
  authorize(): Promise<boolean> {
    return Promise.resolve(false);
  }

  knownActions(): readonly string[] {
    return [];
  }
}
