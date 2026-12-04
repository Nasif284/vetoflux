import { Module, type DynamicModule } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module.ts";
import { IdentityModule, type Identity } from "./modules/identity/identity.module.ts";

/** S4's root module: the deny-by-default guards, then each bounded context. */
@Module({})
export class AppModule {
  static register(identity: Identity, settings: { dashboardOrigin: string }): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AuthModule.register({
          authenticateAccessToken: identity.authenticateAccessToken,
          authorizeWorkspaceAction: identity.authorizeWorkspaceAction,
        }),
        IdentityModule.register(identity, settings),
      ],
    };
  }
}
