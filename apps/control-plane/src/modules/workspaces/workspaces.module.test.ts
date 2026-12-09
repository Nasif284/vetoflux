import { Module, type DynamicModule, type ModuleMetadata } from "@nestjs/common";
import { Test, type TestingModule } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { InMemoryMembershipRepository } from "../../../test/fakes/workspaces/repositories/in-memory-membership.repository.ts";
import { UserId } from "../../shared/domain/value-objects/user-id.value-object.ts";
import { AuthorizeWorkspaceAction } from "./application/use-cases/authorize-workspace-action.use-case.ts";
import { MembershipWorkspaceAuthorizer } from "./interface/http/guards/membership-workspace-authorizer.ts";
import * as workspacesIndex from "./index.ts";
import { WorkspacesModule } from "./workspaces.module.ts";

const EXPORTED_AUTHORIZE = Symbol("ExportedAuthorize");
const EXPORTED_AUTHORIZER_ADAPTER = Symbol("ExportedAuthorizerAdapter");
const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";

@Module({})
class OverrideConsumerModule {}

/** A module that imports the given workspaces module and re-reads the adapter it exports. */
function consumerOf(workspaces: DynamicModule): DynamicModule {
  return {
    module: OverrideConsumerModule,
    imports: [workspaces],
    providers: [
      {
        provide: EXPORTED_AUTHORIZER_ADAPTER,
        useFactory: (adapter: MembershipWorkspaceAuthorizer) => adapter,
        inject: [MembershipWorkspaceAuthorizer],
      },
    ],
  };
}

/** Another module that needs the exported use case and adapter through WorkspacesModule's exports. */
@Module({
  imports: [WorkspacesModule],
  providers: [
    {
      provide: EXPORTED_AUTHORIZE,
      useFactory: (useCase: AuthorizeWorkspaceAction) => useCase,
      inject: [AuthorizeWorkspaceAction],
    },
    {
      provide: EXPORTED_AUTHORIZER_ADAPTER,
      useFactory: (adapter: MembershipWorkspaceAuthorizer) => adapter,
      inject: [MembershipWorkspaceAuthorizer],
    },
  ],
})
class ConsumerModule {}

async function compile(...extra: NonNullable<ModuleMetadata["imports"]>): Promise<TestingModule> {
  return Test.createTestingModule({ imports: [WorkspacesModule, ...extra] }).compile();
}

// Without the plain WorkspacesModule next to it, so a lookup cannot find the unmodified providers.
async function compileOnly(
  ...imports: NonNullable<ModuleMetadata["imports"]>
): Promise<TestingModule> {
  return Test.createTestingModule({ imports }).compile();
}

describe("WorkspacesModule", () => {
  it("provides AuthorizeWorkspaceAction", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(AuthorizeWorkspaceAction, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceAction,
    );
    await moduleRef.close();
  });

  it("index.ts exports the module, AuthorizeWorkspaceAction and the authorizer adapter", () => {
    expect(workspacesIndex.WorkspacesModule).toBe(WorkspacesModule);
    expect(workspacesIndex.AuthorizeWorkspaceAction).toBe(AuthorizeWorkspaceAction);
    expect(workspacesIndex.MembershipWorkspaceAuthorizer).toBe(MembershipWorkspaceAuthorizer);
  });

  it("exports AuthorizeWorkspaceAction to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHORIZE, { strict: false })).toBeInstanceOf(
      AuthorizeWorkspaceAction,
    );
    await moduleRef.close();
  });

  it("denies every workspace action because there are no memberships yet", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorize = moduleRef.get<AuthorizeWorkspaceAction>(EXPORTED_AUTHORIZE, {
      strict: false,
    });

    for (const action of authorize.knownActions()) {
      await expect(
        authorize.execute({
          userId: "0192f0c2-7a3e-7c1d-8f00-ba0987654321",
          workspaceId: "0192f0c2-7a3e-7c1d-8f00-1234567890ab",
          action,
        }),
      ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    }
    await moduleRef.close();
  });

  it("provides the MembershipWorkspaceAuthorizer", async () => {
    const moduleRef = await compile();

    expect(moduleRef.get(MembershipWorkspaceAuthorizer, { strict: false })).toBeInstanceOf(
      MembershipWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("exports the MembershipWorkspaceAuthorizer to importing modules", async () => {
    const moduleRef = await compile(ConsumerModule);

    expect(moduleRef.get(EXPORTED_AUTHORIZER_ADAPTER, { strict: false })).toBeInstanceOf(
      MembershipWorkspaceAuthorizer,
    );
    await moduleRef.close();
  });

  it("the exported authorizer denies every action when no override is given", async () => {
    const moduleRef = await compile(ConsumerModule);
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    for (const action of authorizer.knownActions()) {
      await expect(
        authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action }),
      ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    }
    await moduleRef.close();
  });

  it("withOverrides with no override is the real module and still denies", async () => {
    const moduleRef = await compileOnly(consumerOf(WorkspacesModule.withOverrides({})));
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "read" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });

  it("withOverrides({ memberships }) makes the exported authorizer use that repository", async () => {
    const memberships = new InMemoryMembershipRepository();
    memberships.seedRole(WORKSPACE, UserId.create(USER), "admin");
    const moduleRef = await compileOnly(
      consumerOf(WorkspacesModule.withOverrides({ memberships })),
    );
    const authorizer = moduleRef.get<MembershipWorkspaceAuthorizer>(EXPORTED_AUTHORIZER_ADAPTER, {
      strict: false,
    });

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "manage_agents" }),
    ).resolves.toBe(true);
    await expect(
      authorizer.authorize({
        userId: USER,
        workspaceId: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8b02",
        action: "manage_agents",
      }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
    await moduleRef.close();
  });
});
