import type { DependencyProbe } from "./modules/health/application/ports/services/dependency-probe.port.ts";
import type { RequestAuthenticator } from "./shared/interface/http/guards/authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./shared/interface/http/guards/workspace-access.guard.ts";

/** What tests may swap. Never a guard, the error filter or the validation pipe. */
export interface AppOverrides {
  authenticator?: RequestAuthenticator;
  authorizer?: WorkspaceAuthorizer;
  logDestination?: { write(line: string): void };
  dependencyProbes?: readonly DependencyProbe[];
}
