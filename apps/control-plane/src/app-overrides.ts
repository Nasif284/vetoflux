import type { DynamicModule, Type } from "@nestjs/common";
import type { DependencyProbe } from "./modules/health/index.ts";
import type { GoogleIdentity } from "./modules/identity/index.ts";
import type { MembershipRepository } from "./modules/workspaces/index.ts";
import type { RequestAuthenticator } from "./shared/interface/http/guards/authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./shared/interface/http/guards/workspace-access.guard.ts";

export interface AppOverrides {
  authenticator?: RequestAuthenticator;
  authorizer?: WorkspaceAuthorizer;
  logDestination?: { write(line: string): void };
  dependencyProbes?: readonly DependencyProbe[];
  memberships?: MembershipRepository;
  googleIdentity?: GoogleIdentity;
  extraModules?: readonly (Type | DynamicModule)[];
}
