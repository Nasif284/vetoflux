import type { DynamicModule, Type } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { IDependencyProbe } from "../../src/modules/health/index.ts";
import type { IMembershipRepository } from "../../src/modules/workspaces/application/ports/repositories/membership.repository.port.ts";
import type { IGoogleIdentity } from "../../src/modules/identity/application/ports/services/google-identity.port.ts";
import { createApp, type IAppOverrides } from "../../src/app.factory.ts";
import type { ControlPlaneConfig } from "../../src/shared/infrastructure/config/control-plane-config.ts";
import type { IRequestAuthenticator } from "../../src/shared/interface/http/guards/authentication.guard.ts";
import type { IWorkspaceAuthorizer } from "../../src/shared/interface/http/guards/workspace-access.guard.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { aConfig } from "./config.builder.ts";

export class TestAppBuilder {
  #config: ControlPlaneConfig = aConfig().build();
  #overrides: IAppOverrides = { logDestination: new CapturedLogDestination() };

  withConfig(config: ControlPlaneConfig): this {
    this.#config = config;
    return this;
  }

  withAuthenticator(authenticator: IRequestAuthenticator): this {
    this.#overrides = { ...this.#overrides, authenticator };
    return this;
  }

  withAuthorizer(authorizer: IWorkspaceAuthorizer): this {
    this.#overrides = { ...this.#overrides, authorizer };
    return this;
  }

  withMemberships(memberships: IMembershipRepository): this {
    this.#overrides = { ...this.#overrides, memberships };
    return this;
  }

  withGoogleIdentity(googleIdentity: IGoogleIdentity): this {
    this.#overrides = { ...this.#overrides, googleIdentity };
    return this;
  }

  withLogDestination(logDestination: { write(line: string): void }): this {
    this.#overrides = { ...this.#overrides, logDestination };
    return this;
  }

  withDependencyProbes(dependencyProbes: readonly IDependencyProbe[]): this {
    this.#overrides = { ...this.#overrides, dependencyProbes };
    return this;
  }

  withModules(...extraModules: readonly (Type | DynamicModule)[]): this {
    this.#overrides = { ...this.#overrides, extraModules };
    return this;
  }

  build(): Promise<NestFastifyApplication> {
    return createApp(this.#config, this.#overrides);
  }
}

export function aTestApp(): TestAppBuilder {
  return new TestAppBuilder();
}
