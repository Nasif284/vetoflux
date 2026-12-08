import type { DynamicModule, Type } from "@nestjs/common";
import type { DependencyProbe } from "./modules/health/application/ports/services/dependency-probe.port.ts";
import type { RequestAuthenticator } from "./shared/interface/http/guards/authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./shared/interface/http/guards/workspace-access.guard.ts";

/** What tests may swap. Never a guard, the error filter or the validation pipe. */
export interface AppOverrides {
  authenticator?: RequestAuthenticator;
  authorizer?: WorkspaceAuthorizer;
  logDestination?: { write(line: string): void };
  dependencyProbes?: readonly DependencyProbe[];
  /** Extra modules (e2e fixture controllers). Added after the feature modules; they still run
   * behind the global guards, filter and pipe. */
  extraModules?: readonly (Type | DynamicModule)[];
}
