import type { Principal, RequestAuthenticator } from "./authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./workspace-access.guard.ts";
import { SharedErrors } from "../../../domain/errors/shared.errors.ts";

/** The default binding until sign-in provides a real authenticator: every token is refused. */
export class DenyAllRequestAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    return Promise.reject(SharedErrors.authenticationRequired());
  }
}

/** The default binding: every request denied and no action known (workspace routes refuse). */
export class DenyAllWorkspaceAuthorizer implements WorkspaceAuthorizer {
  authorize(): Promise<boolean> {
    return Promise.resolve(false);
  }

  knownActions(): readonly string[] {
    return [];
  }
}
