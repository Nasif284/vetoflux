import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryUserDirectory } from "../../../../../../test/fakes/workspaces/services/in-memory-user-directory.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { GetCurrentUserUseCase } from "./get-current-user.use-case.ts";
import type { GetCurrentUserInput } from "../../ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { type WorkspaceStatus } from "../../../domain/enums/workspace-status.enum.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const MORE_THAN_TWO_PAGES = 250;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const PROFILE = {
  userId: USER_ID,
  email: EmailAddress.create("ada@example.com"),
  displayName: "Ada Lovelace",
};

// A UUIDv7-looking id; a bigger `n` sorts later.
function uuidFor(prefix: string, n: number): string {
  return `${prefix}-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function workspaceIdOf(n: number): WorkspaceId {
  return WorkspaceId.create(uuidFor("0193a5e0", n));
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const users = new InMemoryUserDirectory();
  const getCurrentUser = new GetCurrentUserUseCase({ users, transaction });

  function addWorkspace(n: number, status: WorkspaceStatus = "active"): Workspace {
    const workspace = Workspace.restore({
      ...restoreFieldsOf(
        Workspace.create({
          id: workspaceIdOf(n),
          slug: WorkspaceSlug.create(`acme-${String(n)}`),
          name: WorkspaceName.create(`Workspace ${String(n)}`),
          timeZone: TimeZone.create("UTC"),
          createdBy: USER_ID,
          now: T0,
        }),
      ),
      status,
    });
    store.workspaces.set(workspace.id.value, workspace);
    return workspace;
  }

  function addMembership(n: number, userId: UserId, role: string): void {
    const membership = Membership.restore({
      id: MembershipId.create(uuidFor("0193a5e1", n * 10 + (userId.equals(USER_ID) ? 1 : 2))),
      workspaceId: workspaceIdOf(n),
      userId,
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
  }

  async function failureOf(request: GetCurrentUserInput): Promise<DomainError> {
    try {
      await getCurrentUser.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected GetCurrentUser to fail");
  }

  return {
    store,
    transaction,
    users,
    getCurrentUser,
    addWorkspace,
    addMembership,
    failureOf,
  };
}

function restoreFieldsOf(workspace: Workspace) {
  return {
    id: workspace.id,
    slug: workspace.slug,
    name: workspace.name,
    timeZone: workspace.timeZone,
    status: workspace.status,
    failModeWriteTools: workspace.failModeWriteTools,
    failModeReadTools: workspace.failModeReadTools,
    auditRetentionClass: workspace.auditRetentionClass,
    dailyBudgetMicros: workspace.dailyBudgetMicros,
    restoreLlmReplies: workspace.restoreLlmReplies,
    configVersion: workspace.configVersion,
    createdBy: workspace.createdBy,
    createdAt: workspace.createdAt,
    archivedAt: workspace.archivedAt,
    version: workspace.version,
  };
}

describe("GetCurrentUser", () => {
  it("fails with VF_UNAUTHENTICATED when the user row is gone", async () => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ userId: USER_ID });

    expect(error.code).toBe("VF_UNAUTHENTICATED");
    expect(transaction.usersSeen).toEqual([]);
  });

  it("rejects with the directory error instead of returning an empty profile", async () => {
    const { users, getCurrentUser } = setup();
    users.add(PROFILE);
    users.failWith(new Error("identity down"));

    await expect(getCurrentUser.execute({ userId: USER_ID })).rejects.toThrow("identity down");
  });

  it("rejects with the repository error instead of returning the user with no workspaces", async () => {
    const { transaction, users, getCurrentUser, addWorkspace, addMembership } = setup();
    users.add(PROFILE);
    addWorkspace(1);
    addMembership(1, USER_ID, "owner");
    transaction.repositories.memberships.failWith(new Error("db down"));

    await expect(getCurrentUser.execute({ userId: USER_ID })).rejects.toThrow("db down");
  });

  it("returns the profile and the caller's workspaces with their roles", async () => {
    const { transaction, users, getCurrentUser, addWorkspace, addMembership } = setup();
    users.add(PROFILE);
    addWorkspace(1);
    addMembership(1, USER_ID, "owner");
    addWorkspace(2);
    addMembership(2, USER_ID, "viewer");
    addWorkspace(3);
    addMembership(3, OTHER_USER_ID, "owner");
    addWorkspace(4, "suspended");
    addMembership(4, USER_ID, "owner");

    const result = await getCurrentUser.execute({ userId: USER_ID });

    expect(result.user.userId.value).toBe(USER_ID.value);
    expect(result.user.email.value).toBe("ada@example.com");
    expect(result.user.displayName).toBe("Ada Lovelace");
    expect(result.workspaces.map((item) => [item.workspace.id.value, item.role.value])).toEqual([
      [uuidFor("0193a5e0", 1), "owner"],
      [uuidFor("0193a5e0", 2), "viewer"],
    ]);
    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(USER_ID)).toBe(true);
  });

  it("returns an empty list when the user belongs to no workspace", async () => {
    const { users, getCurrentUser, addWorkspace, addMembership } = setup();
    users.add(PROFILE);
    addWorkspace(1);
    addMembership(1, OTHER_USER_ID, "owner");

    const result = await getCurrentUser.execute({ userId: USER_ID });

    expect(result.user.userId.value).toBe(USER_ID.value);
    expect(result.workspaces).toEqual([]);
  });

  it("returns every workspace, not only the first page", async () => {
    const { users, getCurrentUser, addWorkspace, addMembership } = setup();
    users.add(PROFILE);
    for (let n = 1; n <= MORE_THAN_TWO_PAGES; n += 1) {
      addWorkspace(n);
      addMembership(n, USER_ID, "viewer");
    }

    const result = await getCurrentUser.execute({ userId: USER_ID });

    const ids = result.workspaces.map((item) => item.workspace.id.value);
    const expectedIds = Array.from({ length: MORE_THAN_TWO_PAGES }, (_unused, index) =>
      uuidFor("0193a5e0", index + 1),
    );
    expect(ids).toEqual(expectedIds);
    expect(new Set(ids).size).toBe(MORE_THAN_TWO_PAGES);
  });
});
