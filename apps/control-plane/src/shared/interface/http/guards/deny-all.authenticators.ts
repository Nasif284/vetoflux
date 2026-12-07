import { DomainError } from "@vetoflux/errors";
import type { Principal, RequestAuthenticator } from "./authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./workspace-access.guard.ts";

/** The default binding until sign-in provides a real authenticator: every token is refused. */
export class DenyAllRequestAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    return Promise.reject(new DomainError("VF_UNAUTHENTICATED", "Authentication required"));
  }
}

/**
 * The default binding until sign-in provides roles: every request is denied, and no action is
 * known, so the app refuses to start if any workspace route exists.
 */
export class DenyAllWorkspaceAuthorizer implements WorkspaceAuthorizer {
  authorize(): Promise<boolean> {
    return Promise.resolve(false);
  }

  knownActions(): readonly string[] {
    return [];
  }
}
