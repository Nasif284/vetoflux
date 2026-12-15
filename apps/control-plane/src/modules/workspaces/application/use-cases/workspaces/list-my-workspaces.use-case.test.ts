import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { ListMyWorkspacesUseCase } from "./list-my-workspaces.use-case.ts";
import type { ListMyWorkspacesInput } from "../../ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { type WorkspaceStatus } from "../../../domain/enums/workspace-status.enum.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DEFAULT_LIMIT = 50;
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");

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
  const listMyWorkspaces = new ListMyWorkspacesUseCase({ transaction });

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

  /** The caller is an owner of active workspaces 1..count. */
  function addCallerWorkspaces(count: number): void {
    for (let n = 1; n <= count; n += 1) {
      addWorkspace(n);
      addMembership(n, USER_ID, "owner");
    }
  }

  async function failureOf(request: ListMyWorkspacesInput): Promise<DomainError> {
    try {
      await listMyWorkspaces.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ListMyWorkspaces to fail");
  }

  return {
    store,
    transaction,
    listMyWorkspaces,
    addWorkspace,
    addMembership,
    addCallerWorkspaces,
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

describe("ListMyWorkspaces", () => {
  it.each([
    ["text", "not-a-uuid"],
    ["a user id with a prefix", `usr_${uuidFor("0193a5e0", 1)}`],
    ["an empty string", ""],
  ])("rejects a cursor that is not a workspace id (%s)", async (_label, after) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ userId: USER_ID, after });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.usersSeen).toEqual([]);
  });

  it.each([
    ["zero", 0],
    ["above 100", 101],
    ["negative", -1],
    ["not a whole number", 1.5],
    ["NaN", Number.NaN],
  ])("rejects a limit outside 1–100 or not a whole number (%s)", async (_label, limit) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ userId: USER_ID, limit });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.usersSeen).toEqual([]);
  });

  it("rejects with the repository error instead of returning an empty list", async () => {
    const { transaction, listMyWorkspaces, addCallerWorkspaces } = setup();
    addCallerWorkspaces(1);
    transaction.repositories.memberships.failWith(new Error("db down"));

    await expect(listMyWorkspaces.execute({ userId: USER_ID })).rejects.toThrow("db down");
  });

  it("lists only workspaces the caller is a member of, with the caller's role", async () => {
    const { transaction, listMyWorkspaces, addWorkspace, addMembership } = setup();
    addWorkspace(1);
    addMembership(1, USER_ID, "owner");
    addWorkspace(2);
    addMembership(2, USER_ID, "viewer");
    addWorkspace(3);
    addMembership(3, OTHER_USER_ID, "owner");

    const result = await listMyWorkspaces.execute({ userId: USER_ID });

    expect(result.items.map((item) => [item.workspace.id.value, item.role.value])).toEqual([
      [uuidFor("0193a5e0", 1), "owner"],
      [uuidFor("0193a5e0", 2), "viewer"],
    ]);
    expect(result.nextCursor).toBeNull();
    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(USER_ID)).toBe(true);
  });

  it("leaves out suspended and archived workspaces", async () => {
    const { listMyWorkspaces, addWorkspace, addMembership } = setup();
    addWorkspace(1);
    addMembership(1, USER_ID, "owner");
    addWorkspace(2, "suspended");
    addMembership(2, USER_ID, "owner");
    addWorkspace(3, "archived");
    addMembership(3, USER_ID, "admin");

    const result = await listMyWorkspaces.execute({ userId: USER_ID });

    expect(result.items.map((item) => item.workspace.id.value)).toEqual([uuidFor("0193a5e0", 1)]);
  });

  it("pages by id with next_cursor null on the last page", async () => {
    const { listMyWorkspaces, addCallerWorkspaces } = setup();
    addCallerWorkspaces(5);

    const first = await listMyWorkspaces.execute({ userId: USER_ID, limit: 2 });
    expect(first.items.map((item) => item.workspace.id.value)).toEqual([
      uuidFor("0193a5e0", 1),
      uuidFor("0193a5e0", 2),
    ]);
    expect(first.nextCursor).toBe(uuidFor("0193a5e0", 2));

    const second = await listMyWorkspaces.execute({
      userId: USER_ID,
      limit: 2,
      after: first.nextCursor ?? undefined,
    });
    expect(second.items.map((item) => item.workspace.id.value)).toEqual([
      uuidFor("0193a5e0", 3),
      uuidFor("0193a5e0", 4),
    ]);
    expect(second.nextCursor).toBe(uuidFor("0193a5e0", 4));

    const last = await listMyWorkspaces.execute({
      userId: USER_ID,
      limit: 2,
      after: second.nextCursor ?? undefined,
    });
    expect(last.items.map((item) => item.workspace.id.value)).toEqual([uuidFor("0193a5e0", 5)]);
    expect(last.nextCursor).toBeNull();
  });

  it("has no next cursor on the last page when the count is a multiple of the limit", async () => {
    const { listMyWorkspaces, addCallerWorkspaces } = setup();
    addCallerWorkspaces(4);

    const first = await listMyWorkspaces.execute({ userId: USER_ID, limit: 2 });
    const second = await listMyWorkspaces.execute({
      userId: USER_ID,
      limit: 2,
      after: first.nextCursor ?? undefined,
    });

    expect(first.nextCursor).toBe(uuidFor("0193a5e0", 2));
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
  });

  it("uses 50 as the limit when none is given", async () => {
    const { listMyWorkspaces, addCallerWorkspaces } = setup();
    addCallerWorkspaces(DEFAULT_LIMIT + 1);

    const result = await listMyWorkspaces.execute({ userId: USER_ID });

    expect(result.items).toHaveLength(DEFAULT_LIMIT);
    expect(result.nextCursor).toBe(uuidFor("0193a5e0", DEFAULT_LIMIT));
  });
});
