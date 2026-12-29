import type { DynamicModule, Type } from "@nestjs/common";
import type { IDependencyProbe } from "./modules/health/index.ts";
import type { IGoogleIdentity } from "./modules/identity/index.ts";
import type { IMembershipRepository } from "./modules/workspaces/index.ts";
import type { IRequestAuthenticator } from "./shared/interface/http/guards/authentication.guard.ts";
import type { IWorkspaceAuthorizer } from "./shared/interface/http/guards/workspace-access.guard.ts";

export interface IAppOverrides {
  authenticator?: IRequestAuthenticator;
  authorizer?: IWorkspaceAuthorizer;
  logDestination?: { write(line: string): void };
  dependencyProbes?: readonly IDependencyProbe[];
  memberships?: IMembershipRepository;
  googleIdentity?: IGoogleIdentity;
  extraModules?: readonly (Type | DynamicModule)[];
}
