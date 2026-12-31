import { Module, type DynamicModule } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import type { Logger } from "@vetoflux/logger";
import { AgentsModule } from "./modules/agents/index.ts";
import { HealthModule } from "./modules/health/index.ts";
import { IdentityModule, IdentityRequestAuthenticator } from "./modules/identity/index.ts";
import { PoliciesModule } from "./modules/policies/index.ts";
import { UpstreamsModule } from "./modules/upstreams/index.ts";
import { MembershipWorkspaceAuthorizer, WorkspacesModule } from "./modules/workspaces/index.ts";
import { ConfigModule } from "./shared/infrastructure/config/config.module.ts";
import type { ControlPlaneConfig } from "./shared/infrastructure/config/control-plane-config.ts";
import { LOGGER, LoggerModule } from "./shared/infrastructure/logging/logger.module.ts";
import { PrismaModule } from "./shared/infrastructure/prisma/prisma.module.ts";
import { ResponseEnvelopeInterceptor } from "./shared/interface/http/interceptors/response-envelope.interceptor.ts";
import { GlobalErrorFilter } from "./shared/interface/http/filters/error.filter.ts";
import {
  AuthenticationGuard,
  REQUEST_AUTHENTICATOR,
} from "./shared/interface/http/guards/authentication.guard.ts";
import {
  WORKSPACE_AUTHORIZER,
  WorkspaceAccessGuard,
} from "./shared/interface/http/guards/workspace-access.guard.ts";
import { createValidationPipe } from "./shared/interface/http/pipes/validation.pipe.ts";
import type { IAppOverrides } from "./app-overrides.ts";

@Module({})
export class AppModule {
  static forRoot(
    config: ControlPlaneConfig,
    logger: Logger,
    overrides: IAppOverrides = {},
  ): DynamicModule {
    const identity =
      overrides.googleIdentity === undefined
        ? IdentityModule
        : IdentityModule.withOverrides({ googleIdentity: overrides.googleIdentity });
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggerModule.forRoot(logger),
        PrismaModule,
        overrides.dependencyProbes === undefined
          ? HealthModule
          : HealthModule.withProbes(overrides.dependencyProbes),
        identity,
        WorkspacesModule.register(
          overrides.memberships === undefined
            ? { identity }
            : { identity, memberships: overrides.memberships },
        ),
        AgentsModule,
        UpstreamsModule,
        PoliciesModule,
        ...(overrides.extraModules ?? []),
      ],
      providers: [
        { provide: APP_PIPE, useFactory: createValidationPipe },
        {
          provide: APP_FILTER,
          useFactory: (log: Logger) => new GlobalErrorFilter(log),
          inject: [LOGGER],
        },
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
        {
          provide: REQUEST_AUTHENTICATOR,
          useFactory: (real: IdentityRequestAuthenticator) => overrides.authenticator ?? real,
          inject: [IdentityRequestAuthenticator],
        },
        {
          provide: WORKSPACE_AUTHORIZER,
          useFactory: (real: MembershipWorkspaceAuthorizer) => overrides.authorizer ?? real,
          inject: [MembershipWorkspaceAuthorizer],
        },
        // Security: authentication runs before the workspace check; overrides never remove a guard.
        { provide: APP_GUARD, useClass: AuthenticationGuard },
        { provide: APP_GUARD, useClass: WorkspaceAccessGuard },
      ],
    };
  }
}
