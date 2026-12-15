import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { Membership } from "../../domain/entities/membership.entity.ts";
import { Workspace } from "../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../domain/value-objects/membership-id.value-object.ts";
import { TimeZone } from "../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../domain/value-objects/workspace-slug.value-object.ts";
import { RolePermissions } from "../../domain/services/role-permissions.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { AuthorizeWorkspaceActionUseCase } from "./authorize-workspace-action.use-case.ts";
import { type WorkspaceStatus } from "../../domain/enums/workspace-status.enum.ts";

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
  const transaction = new InMemoryWorkspacesTransaction(new InMemoryWorkspacesStore());
  const memberships = transaction.repositories.memberships;
  const useCase = new AuthorizeWorkspaceActionUseCase({
    transaction,
    permissions: new RolePermissions(),
  });
  return { memberships, transaction, useCase };
}

const MEMBERSHIP_ID = "0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8c11";
const T0 = new Date("2026-12-08T10:00:00Z");

// The user owns WORKSPACE_A, stored with a real workspace in the given status.
function setupWithStoredWorkspace(status: WorkspaceStatus) {
  const store = new InMemoryWorkspacesStore();
  const userId = UserId.create(USER);
  const created = Workspace.create({
    id: WorkspaceId.create(WORKSPACE_A),
    slug: WorkspaceSlug.create("acme"),
    name: WorkspaceName.create("Acme"),
    timeZone: TimeZone.create("UTC"),
    createdBy: userId,
    now: T0,
  });
  const workspace = Workspace.restore({
    id: created.id,
    slug: created.slug,
    name: created.name,
    timeZone: created.timeZone,
    status,
    failModeWriteTools: created.failModeWriteTools,
    failModeReadTools: created.failModeReadTools,
    auditRetentionClass: created.auditRetentionClass,
    dailyBudgetMicros: created.dailyBudgetMicros,
    restoreLlmReplies: created.restoreLlmReplies,
    configVersion: created.configVersion,
    createdBy: created.createdBy,
    createdAt: created.createdAt,
    archivedAt: status === "archived" ? T0 : null,
    version: created.version,
  });
  store.workspaces.set(workspace.id.value, workspace);
  const membership = Membership.grantOwner({
    id: MembershipId.create(MEMBERSHIP_ID),
    workspaceId: workspace.id,
    userId,
    now: T0,
  });
  store.memberships.set(membership.id.value, membership);
  const transaction = new InMemoryWorkspacesTransaction(store);
  const useCase = new AuthorizeWorkspaceActionUseCase({
    transaction,
    permissions: new RolePermissions(),
  });
  return { useCase };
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

  it("reads the role inside an asUser transaction for the caller", async () => {
    const { memberships, transaction, useCase } = setup();
    memberships.seedRole(WORKSPACE_A, UserId.create(USER), "owner");
    await useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" });
    expect(transaction.usersSeen).toEqual([UserId.create(USER)]);
  });

  it("opens no transaction for an unknown action", async () => {
    const { transaction, useCase } = setup();
    const error = await rejection(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "delete_everything" }),
    );
    expectForbidden(error);
    expect(transaction.usersSeen).toEqual([]);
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

  it.each(["suspended", "archived"] as const)(
    "denies a member of a workspace that is %s",
    async (status) => {
      const { useCase } = setupWithStoredWorkspace(status);
      const { useCase: nonMemberUseCase } = setup();
      const notMember = expectForbidden(
        await rejection(
          nonMemberUseCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" }),
        ),
      );
      const denied = expectForbidden(
        await rejection(
          useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" }),
        ),
      );
      expect(denied.message).toBe(notMember.message);
    },
  );

  it("allows a member of an active workspace stored with its membership", async () => {
    const { useCase } = setupWithStoredWorkspace("active");
    await expect(
      useCase.execute({ userId: USER, workspaceId: WORKSPACE_A, action: "read" }),
    ).resolves.toBeUndefined();
  });
});
