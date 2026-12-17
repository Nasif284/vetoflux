import type { Principal, RequestAuthenticator } from "./authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./workspace-access.guard.ts";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

export class DenyAllRequestAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    return Promise.reject(SharedErrors.authenticationRequired());
  }
}

export class DenyAllWorkspaceAuthorizer implements WorkspaceAuthorizer {
  authorize(): Promise<boolean> {
    return Promise.resolve(false);
  }

  knownActions(): readonly string[] {
    return [];
  }
}
