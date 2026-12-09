import { Module, type DynamicModule, type Provider } from "@nestjs/common";
import type { MembershipRepository } from "./application/ports/repositories/membership.repository.port.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { RolePermissions } from "./domain/services/role-permissions.ts";
import { NoMembershipsRepository } from "./infrastructure/placeholder/no-memberships.repository.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";

/** Test-only replacement for the binding that e2e tests cannot reach for real. */
export interface WorkspacesOverrides {
  memberships?: MembershipRepository;
}

const MEMBERSHIPS = Symbol("MembershipRepository");

@Module({
  providers: [
    { provide: MEMBERSHIPS, useFactory: (): MembershipRepository => new NoMembershipsRepository() },
    {
      provide: AuthorizeWorkspaceAction,
      useFactory: (memberships: MembershipRepository): AuthorizeWorkspaceAction =>
        new AuthorizeWorkspaceAction({ memberships, permissions: new RolePermissions() }),
      inject: [MEMBERSHIPS],
    },
    {
      provide: MembershipWorkspaceAuthorizer,
      useFactory: (authorize: AuthorizeWorkspaceAction): MembershipWorkspaceAuthorizer =>
        new MembershipWorkspaceAuthorizer(authorize),
      inject: [AuthorizeWorkspaceAction],
    },
  ],
  exports: [AuthorizeWorkspaceAction, MembershipWorkspaceAuthorizer],
})
export class WorkspacesModule {
  /** WorkspacesModule with the given memberships instead of the real repository (tests). */
  static withOverrides(overrides: WorkspacesOverrides): DynamicModule {
    const providers: Provider[] = [];
    if (overrides.memberships !== undefined) {
      providers.push({ provide: MEMBERSHIPS, useValue: overrides.memberships });
    }
    return { module: WorkspacesModule, providers };
  }
}
