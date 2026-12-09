import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryMembershipRepository } from "../../../../../test/fakes/workspaces/repositories/in-memory-membership.repository.ts";
import { RolePermissions } from "../../domain/services/role-permissions.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { AuthorizeWorkspaceAction } from "./authorize-workspace-action.use-case.ts";

const USER = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const WORKSPACE_A = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
const WORKSPACE_B = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8b02";

const API_ACTIONS = [
  "read",
  "decide_approvals",
  "manage_agents",
  "manage_policies",
  "manage_workspace",
  "manage_members",
  "start_audit_jobs",
  "archive_workspace",
];

function setup() {
  const memberships = new InMemoryMembershipRepository();
  const useCase = new AuthorizeWorkspaceAction({
    memberships,
    permissions: new RolePermissions(),
  });
  return { memberships, useCase };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

function expectForbidden(error: unknown): DomainError {
  expect(error).toBeInstanceOf(DomainError);
  const domainError = error as DomainError;
  expect(domainError.code).toBe("VF_FORBIDDEN");
  return domainError;
}

describe("AuthorizeWorkspaceAction", () => {
  it("fails with VF_FORBIDDEN when the user has no membership in the workspace", async () => {
    const { useCase } = setup();
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" }),
    );
    expectForbidden(error);
  });

  it("fails with VF_FORBIDDEN for a viewer managing agents", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "viewer");
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "manage_agents" }),
    );
    expectForbidden(error);
  });

  it("fails for an admin archiving the workspace", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "admin");
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "archive_workspace" }),
    );
    expectForbidden(error);
  });

  it("allows a viewer to start an audit export", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "viewer");
    await expect(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "start_audit_jobs" }),
    ).resolves.toBeUndefined();
  });

  it("allows an owner to archive the workspace", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "owner");
    await expect(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "archive_workspace" }),
    ).resolves.toBeUndefined();
  });

  it("a membership in workspace A gives nothing in workspace B", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "owner");
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_B, action: "read" }),
    );
    expectForbidden(error);
  });

  it("fails with VF_FORBIDDEN for an unknown action without asking the repository", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "owner");
    for (const action of ["delete_everything", "", "__proto__", "READ"]) {
      const error = await rejection(
        useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action }),
      );
      expectForbidden(error);
    }
    expect(memberships.findRoleCalls).toBe(0);
  });

  it("does not turn a repository failure into an allow", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "owner");
    const failure = new Error("database down");
    memberships.failWith(failure);
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" }),
    );
    expect(error).toBe(failure);
  });

  it("uses the same message for a non-member and for a role that is not allowed", async () => {
    const { memberships, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "viewer");
    const notMember = expectForbidden(
      await rejection(
        useCase.execute({ userId: USER, workspaceId: WORKSPACE_B, action: "manage_agents" }),
      ),
    );
    const notAllowed = expectForbidden(
      await rejection(
        useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "manage_agents" }),
      ),
    );
    expect(notMember.message).toBe(notAllowed.message);
  });

  it("knownActions lists exactly the eight api.md actions", () => {
    const { useCase } = setup();
    expect([...useCase.knownActions()].sort()).toEqual([...API_ACTIONS].sort());
  });
});
