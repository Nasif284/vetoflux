import { Module, type DynamicModule } from "@nestjs/common";
import { APP_GUARD, DiscoveryModule } from "@nestjs/core";
import type {
  AuthenticateAccessToken,
  AuthorizeWorkspaceAction,
} from "../modules/identity/index.ts";
import { AccessTokenGuard } from "./access-token.guard.ts";
import { AUTHENTICATE_ACCESS_TOKEN, AUTHORIZE_WORKSPACE_ACTION } from "./auth.tokens.ts";
import { RouteAuthCheck } from "./route-auth-check.ts";
import { WorkspaceRoleGuard } from "./workspace-role.guard.ts";

/**
 * Deny-by-default for every S4 route (spec §4.7). Import once, in the root module.
 *
 * The two guards are global and run in this order: first the access token, then the workspace
 * role. Nest runs global guards in the order they are registered.
 */
@Module({})
export class AuthModule {
  static register(deps: {
    authenticateAccessToken: AuthenticateAccessToken;
    authorizeWorkspaceAction: AuthorizeWorkspaceAction;
  }): DynamicModule {
    return {
      module: AuthModule,
      global: true,
      imports: [DiscoveryModule],
      providers: [
        { provide: AUTHENTICATE_ACCESS_TOKEN, useValue: deps.authenticateAccessToken },
        { provide: AUTHORIZE_WORKSPACE_ACTION, useValue: deps.authorizeWorkspaceAction },
        { provide: APP_GUARD, useClass: AccessTokenGuard },
        { provide: APP_GUARD, useClass: WorkspaceRoleGuard },
        RouteAuthCheck,
      ],
    };
  }
}
