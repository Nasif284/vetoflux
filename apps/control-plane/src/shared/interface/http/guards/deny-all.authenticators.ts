import { DomainError } from "@vetoflux/errors";
import type { Principal, RequestAuthenticator } from "./authentication.guard.ts";

/** The default binding until sign-in provides a real authenticator: every token is refused. */
export class DenyAllRequestAuthenticator implements RequestAuthenticator {
  authenticate(): Promise<Principal> {
    return Promise.reject(new DomainError("VF_UNAUTHENTICATED", "Authentication required"));
  }
}
