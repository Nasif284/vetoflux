import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { AuthorizeWorkspaceActionUseCase } from "../../../application/use-cases/authorize-workspace-action.use-case.ts";
import { RolePermissions } from "../../../domain/services/role-permissions.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { MembershipWorkspaceAuthorizer } from "./membership-workspace-authorizer.ts";

const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";

function setup() {
  const transaction = new InMemoryWorkspacesTransaction(new InMemoryWorkspacesStore());
  const memberships = transaction.repositories.memberships;
  const useCase = new AuthorizeWorkspaceActionUseCase({
    transaction,
    permissions: new RolePermissions(),
  });
  return { memberships, useCase, authorizer: new MembershipWorkspaceAuthorizer(useCase) };
}

describe("MembershipWorkspaceAuthorizer", () => {
  it("resolves exactly true for a role the action allows", async () => {
    const { memberships, authorizer } = setup();
    memberships.seedRole(WORKSPACE, UserId.create(USER), "admin");

    const allowed = await authorizer.authorize({
      userId: USER,
      workspaceId: WORKSPACE,
      action: "manage_agents",
    });

    expect(allowed).toBe(true);
  });

  it("rejects with VF_FORBIDDEN for a user who is not a member", async () => {
    const { authorizer } = setup();

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "read" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
  });

  it("rejects with VF_FORBIDDEN for a role the action does not allow", async () => {
    const { memberships, authorizer } = setup();
    memberships.seedRole(WORKSPACE, UserId.create(USER), "viewer");

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "manage_agents" }),
    ).rejects.toMatchObject({ code: "VF_FORBIDDEN" });
  });

  it("lets a repository failure propagate unchanged", async () => {
    const { memberships, authorizer } = setup();
    const failure = new Error("database down");
    memberships.failWith(failure);

    await expect(
      authorizer.authorize({ userId: USER, workspaceId: WORKSPACE, action: "read" }),
    ).rejects.toBe(failure);
  });

  it("knows the same actions as the use case", () => {
    const { useCase, authorizer } = setup();

    expect(authorizer.knownActions()).toEqual(useCase.knownActions());
  });
});
