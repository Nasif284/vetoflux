import type { DynamicModule, Type } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { DependencyProbe } from "../../src/modules/health/index.ts";
import type { MembershipRepository } from "../../src/modules/workspaces/application/ports/repositories/membership.repository.port.ts";
import type { GoogleIdentity } from "../../src/modules/identity/application/ports/services/google-identity.port.ts";
import { createApp, type AppOverrides } from "../../src/app.factory.ts";
import type { ControlPlaneConfig } from "../../src/shared/infrastructure/config/control-plane-config.ts";
import type { RequestAuthenticator } from "../../src/shared/interface/http/guards/authentication.guard.ts";
import type { WorkspaceAuthorizer } from "../../src/shared/interface/http/guards/workspace-access.guard.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { aConfig } from "./config.builder.ts";

/** Builds the real app through createApp; the defaults keep a test silent. */
export class TestAppBuilder {
  #config: ControlPlaneConfig = aConfig().build();
  #overrides: AppOverrides = { logDestination: new CapturedLogDestination() };

  withConfig(config: ControlPlaneConfig): this {
    this.#config = config;
    return this;
  }

  withAuthenticator(authenticator: RequestAuthenticator): this {
    this.#overrides = { ...this.#overrides, authenticator };
    return this;
  }

  withAuthorizer(authorizer: WorkspaceAuthorizer): this {
    this.#overrides = { ...this.#overrides, authorizer };
    return this;
  }

  /** Replaces the membership lookup, until the real workspace tables exist. */
  withMemberships(memberships: MembershipRepository): this {
    this.#overrides = { ...this.#overrides, memberships };
    return this;
  }

  /** Replaces Google, the third-party edge of sign-in. */
  withGoogleIdentity(googleIdentity: GoogleIdentity): this {
    this.#overrides = { ...this.#overrides, googleIdentity };
    return this;
  }

  withLogDestination(logDestination: { write(line: string): void }): this {
    this.#overrides = { ...this.#overrides, logDestination };
    return this;
  }

  withDependencyProbes(dependencyProbes: readonly DependencyProbe[]): this {
    this.#overrides = { ...this.#overrides, dependencyProbes };
    return this;
  }

  /** Adds test-only modules (fixture controllers) to the real app. */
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
