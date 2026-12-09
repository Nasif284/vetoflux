import type { DynamicModule, Type } from "@nestjs/common";
import type { DependencyProbe } from "./modules/health/index.ts";
import type { GoogleIdentity } from "./modules/identity/index.ts";
import type { MembershipRepository } from "./modules/workspaces/index.ts";
import type { RequestAuthenticator } from "./shared/interface/http/guards/authentication.guard.ts";
import type { WorkspaceAuthorizer } from "./shared/interface/http/guards/workspace-access.guard.ts";

/** What tests may swap. Never a guard, the error filter or the validation pipe. */
export interface AppOverrides {
  authenticator?: RequestAuthenticator;
  authorizer?: WorkspaceAuthorizer;
  logDestination?: { write(line: string): void };
  dependencyProbes?: readonly DependencyProbe[];
  /** Memberships for the real authorizer, until the memberships table exists (spec s4-sign-in Q2). */
  memberships?: MembershipRepository;
  /** A fake Google for e2e sign-in; the real one needs accounts.google.com. */
  googleIdentity?: GoogleIdentity;
  /** Extra modules (e2e fixture controllers). Added after the feature modules; they still run
   * behind the global guards, filter and pipe. */
  extraModules?: readonly (Type | DynamicModule)[];
}
