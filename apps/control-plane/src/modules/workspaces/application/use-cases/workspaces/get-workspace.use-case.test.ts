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
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { GetWorkspaceUseCase } from "./get-workspace.use-case.ts";
import type { IGetWorkspaceInput } from "../../ports/use-cases/workspaces/get-workspace.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const MEMBERSHIP_ID = MembershipId.create("0193a5e1-7b1c-7d2e-8f3a-4b5c6d7e8f01");

function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const getWorkspace = new GetWorkspaceUseCase({ transaction });

  function input(): IGetWorkspaceInput {
    return { workspaceId: WORKSPACE_ID, userId: USER_ID };
  }

  function addWorkspace(): void {
    const workspace = Workspace.create({
      id: WORKSPACE_ID,
      slug: WorkspaceSlug.create("acme-prod"),
      name: WorkspaceName.create("Acme Production"),
      timeZone: TimeZone.create("UTC"),
      createdBy: USER_ID,
      now: T0,
    });
    store.workspaces.set(workspace.id.value, workspace);
  }

  function addMembership(role: string): void {
    const membership = Membership.restore({
      id: MEMBERSHIP_ID,
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
  }

  async function failureOf(request: IGetWorkspaceInput): Promise<DomainError> {
    try {
      await getWorkspace.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected GetWorkspace to fail");
  }

  return { store, transaction, getWorkspace, input, addWorkspace, addMembership, failureOf };
}

describe("GetWorkspace", () => {
  it("fails with VF_NOT_FOUND when the workspace is gone", async () => {
    const { input, addMembership, failureOf } = setup();
    addMembership("admin");

    const error = await failureOf(input());

    expect(error.code).toBe("VF_NOT_FOUND");
  });

  it("fails with VF_FORBIDDEN when the caller is no longer a member", async () => {
    const { input, addWorkspace, failureOf } = setup();
    addWorkspace();

    const error = await failureOf(input());

    expect(error.code).toBe("VF_FORBIDDEN");
  });

  it("rejects with the repository error when the database fails", async () => {
    const { transaction, getWorkspace, input, addWorkspace, addMembership } = setup();
    addWorkspace();
    addMembership("admin");
    transaction.repositories.workspaces.failWith(new Error("db down"));

    await expect(getWorkspace.execute(input())).rejects.toThrow("db down");
  });

  it("returns the workspace and the caller's role", async () => {
    const { transaction, getWorkspace, input, addWorkspace, addMembership } = setup();
    addWorkspace();
    addMembership("admin");

    const result = await getWorkspace.execute(input());

    expect(result.workspace.id.equals(WORKSPACE_ID)).toBe(true);
    expect(result.role.value).toBe("admin");
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(USER_ID)).toBe(true);
  });
});
