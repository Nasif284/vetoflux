import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { ListMembersUseCase } from "./list-members.use-case.ts";
import type { ListMembersInput } from "../../ports/use-cases/members/list-members.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const DEFAULT_LIMIT = 50;
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

// A UUIDv7-looking id; a bigger `n` sorts later.
function uuidFor(prefix: string, n: number): string {
  return `${prefix}-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const listMembers = new ListMembersUseCase({ transaction });
  const profiledUsers = new Set<string>();

  /** Adds a member (a new user with a profile) to a workspace; membership ids sort by `n`. */
  function addMember(
    n: number,
    options: { workspaceId?: WorkspaceId; userId?: UserId; role?: string; createdAt?: Date } = {},
  ): { userId: UserId; membershipId: MembershipId } {
    const userId = options.userId ?? UserId.create(uuidFor("0193a5e2", n));
    const membershipId = MembershipId.create(uuidFor("0193a5e1", n));
    // A user has one profile: a second membership of the same user keeps the first one.
    if (!profiledUsers.has(userId.value)) {
      profiledUsers.add(userId.value);
      transaction.repositories.memberProfiles.addProfile({
        userId,
        email: EmailAddress.create(`member${String(n)}@example.com`),
        displayName: `Member ${String(n)}`,
      });
    }
    store.memberships.set(
      membershipId.value,
      Membership.restore({
        id: membershipId,
        workspaceId: options.workspaceId ?? WORKSPACE_ID,
        userId,
        role: Role.create(options.role ?? "viewer"),
        invitedBy: null,
        createdAt: options.createdAt ?? T0,
        updatedAt: T0,
        version: 1,
      }),
    );
    return { userId, membershipId };
  }

  function addMembers(count: number): void {
    for (let n = 1; n <= count; n += 1) {
      addMember(n);
    }
  }

  async function failureOf(request: ListMembersInput): Promise<DomainError> {
    try {
      await listMembers.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ListMembers to fail");
  }

  return { store, transaction, listMembers, addMember, addMembers, failureOf };
}

describe("ListMembers", () => {
  it.each([
    ["text", "not-a-uuid"],
    ["a membership id with a prefix", `mem_${uuidFor("0193a5e1", 1)}`],
    ["an empty string", ""],
  ])("rejects a cursor that is not a membership id (%s)", async (_label, after) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ workspaceId: WORKSPACE_ID, userId: CALLER_ID, after });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it.each([
    ["zero", 0],
    ["above 100", 101],
    ["negative", -1],
    ["not a whole number", 1.5],
    ["NaN", Number.NaN],
  ])("rejects a limit outside 1–100 or not a whole number (%s)", async (_label, limit) => {
    const { transaction, failureOf } = setup();

    const error = await failureOf({ workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit });

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("rejects with the repository error instead of returning an empty list", async () => {
    const { transaction, listMembers, addMembers } = setup();
    addMembers(1);
    transaction.repositories.memberProfiles.failWith(new Error("db down"));

    await expect(
      listMembers.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID }),
    ).rejects.toThrow("db down");
  });

  it("lists members of this workspace only", async () => {
    const { transaction, listMembers, addMember } = setup();
    const joinedAt = new Date("2026-12-01T09:30:00Z");
    const owner = addMember(1, { userId: CALLER_ID, role: "owner", createdAt: joinedAt });
    const viewer = addMember(2, { role: "viewer" });
    addMember(3, { workspaceId: OTHER_WORKSPACE_ID });
    addMember(4, { workspaceId: OTHER_WORKSPACE_ID, userId: CALLER_ID, role: "owner" });

    const result = await listMembers.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items.map((item) => item.membershipId.value)).toEqual([
      owner.membershipId.value,
      viewer.membershipId.value,
    ]);
    const first = result.items[0];
    expect(first?.userId.value).toBe(CALLER_ID.value);
    expect(first?.email.value).toBe("member1@example.com");
    expect(first?.displayName).toBe("Member 1");
    expect(first?.role.value).toBe("owner");
    expect(first?.version).toBe(1);
    expect(first?.joinedAt).toEqual(joinedAt);
    expect(result.nextCursor).toBeNull();
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });

  it("pages by membership id with next_cursor null on the last page", async () => {
    const { listMembers, addMembers } = setup();
    addMembers(5);
    const base = { workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit: 2 };

    const first = await listMembers.execute(base);
    expect(first.items.map((item) => item.membershipId.value)).toEqual([
      uuidFor("0193a5e1", 1),
      uuidFor("0193a5e1", 2),
    ]);
    expect(first.nextCursor).toBe(uuidFor("0193a5e1", 2));

    const second = await listMembers.execute({ ...base, after: first.nextCursor ?? undefined });
    expect(second.items.map((item) => item.membershipId.value)).toEqual([
      uuidFor("0193a5e1", 3),
      uuidFor("0193a5e1", 4),
    ]);
    expect(second.nextCursor).toBe(uuidFor("0193a5e1", 4));

    const last = await listMembers.execute({ ...base, after: second.nextCursor ?? undefined });
    expect(last.items.map((item) => item.membershipId.value)).toEqual([uuidFor("0193a5e1", 5)]);
    expect(last.nextCursor).toBeNull();
  });

  it("has no next cursor on the last page when the count is a multiple of the limit", async () => {
    const { listMembers, addMembers } = setup();
    addMembers(4);
    const base = { workspaceId: WORKSPACE_ID, userId: CALLER_ID, limit: 2 };

    const first = await listMembers.execute(base);
    const second = await listMembers.execute({ ...base, after: first.nextCursor ?? undefined });

    expect(first.nextCursor).toBe(uuidFor("0193a5e1", 2));
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
  });

  it("uses 50 as the limit when none is given", async () => {
    const { listMembers, addMembers } = setup();
    addMembers(DEFAULT_LIMIT + 1);

    const result = await listMembers.execute({ workspaceId: WORKSPACE_ID, userId: CALLER_ID });

    expect(result.items).toHaveLength(DEFAULT_LIMIT);
    expect(result.nextCursor).toBe(uuidFor("0193a5e1", DEFAULT_LIMIT));
  });
});
