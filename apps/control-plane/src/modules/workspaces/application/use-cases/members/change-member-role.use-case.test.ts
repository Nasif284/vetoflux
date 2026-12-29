import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { recordCalls } from "../../../../../../test/fakes/shared/services/call-recorder.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { ChangeMemberRoleUseCase } from "./change-member-role.use-case.ts";
import type { IChangeMemberRoleInput } from "../../ports/use-cases/members/change-member-role.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const IP = "203.0.113.7";

function uuidFor(prefix: string, n: number): string {
  return `${prefix}-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const transaction = new InMemoryWorkspacesTransaction(store);
  const clock = new FixedClock(NOW);
  const changeMemberRole = new ChangeMemberRoleUseCase({ transaction, clock });

  function addWorkspace(id: WorkspaceId = WORKSPACE_ID): void {
    const workspace = Workspace.restore(
      restoreFieldsOf(
        Workspace.create({
          id,
          slug: WorkspaceSlug.create(`acme-${id.value.slice(-4)}`),
          name: WorkspaceName.create("Acme"),
          timeZone: TimeZone.create("UTC"),
          createdBy: CALLER_ID,
          now: T0,
        }),
      ),
    );
    store.workspaces.set(workspace.id.value, workspace);
  }

  function addMember(
    n: number,
    role: string,
    options: { workspaceId?: WorkspaceId; userId?: UserId; version?: number } = {},
  ): { userId: UserId; membershipId: MembershipId } {
    const userId = options.userId ?? UserId.create(uuidFor("0193a5e2", n));
    const membershipId = MembershipId.create(uuidFor("0193a5e1", n));
    store.memberships.set(
      membershipId.value,
      Membership.restore({
        id: membershipId,
        workspaceId: options.workspaceId ?? WORKSPACE_ID,
        userId,
        role: Role.create(role),
        invitedBy: null,
        createdAt: T0,
        updatedAt: T0,
        version: options.version ?? 1,
      }),
    );
    return { userId, membershipId };
  }

  function addInviteBy(
    n: number,
    createdBy: UserId,
    options: { workspaceId?: WorkspaceId; accepted?: boolean } = {},
  ): InviteId {
    const id = InviteId.create(uuidFor("0193a5e3", n));
    const accepted = options.accepted ?? false;
    store.invites.set(
      id.value,
      Invite.restore({
        id,
        workspaceId: options.workspaceId ?? WORKSPACE_ID,
        email: EmailAddress.create(`invitee${String(n)}@example.com`),
        role: InviteRole.create("admin"),
        tokenHash: TokenHash.create(new Uint8Array(32).fill(n % 256)),
        createdBy,
        createdAt: T0,
        expiresAt: new Date("2026-12-15T10:00:00Z"),
        acceptedAt: accepted ? T0 : null,
        acceptedBy: accepted ? CALLER_ID : null,
      }),
    );
    return id;
  }

  function addCaller(role: string): MembershipId {
    addWorkspace();
    return addMember(99, role, { userId: CALLER_ID }).membershipId;
  }

  function requestFor(
    membershipId: MembershipId | string,
    role: string,
    overrides: Partial<IChangeMemberRoleInput> = {},
  ): IChangeMemberRoleInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: CALLER_ID,
      membershipId: typeof membershipId === "string" ? membershipId : membershipId.value,
      role,
      version: 1,
      ip: IP,
      ...overrides,
    };
  }

  async function failureOf(request: IChangeMemberRoleInput): Promise<DomainError> {
    try {
      await changeMemberRole.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected ChangeMemberRole to fail");
  }

  function storedRole(membershipId: MembershipId): string | undefined {
    return store.memberships.get(membershipId.value)?.role.value;
  }

  return {
    store,
    transaction,
    changeMemberRole,
    addWorkspace,
    addMember,
    addCaller,
    addInviteBy,
    requestFor,
    failureOf,
    storedRole,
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

describe("ChangeMemberRole", () => {
  it("rejects an unknown role before opening a transaction", async () => {
    const { transaction, addCaller, addMember, requestFor, failureOf } = setup();
    addCaller("owner");
    const target = addMember(1, "viewer");

    const error = await failureOf(requestFor(target.membershipId, "superuser"));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it.each([
    ["zero", 0],
    ["negative", -1],
    ["not a whole number", 1.5],
    ["NaN", Number.NaN],
  ])("rejects a version that is not a whole number of at least 1 (%s)", async (_label, version) => {
    const { transaction, addCaller, addMember, requestFor, failureOf } = setup();
    addCaller("owner");
    const target = addMember(1, "viewer");

    const error = await failureOf(requestFor(target.membershipId, "admin", { version }));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it.each([
    ["text", "not-a-uuid"],
    ["a membership id with a prefix", `mem_${uuidFor("0193a5e1", 1)}`],
  ])("fails with VF_NOT_FOUND for a membership id that is not a UUID (%s)", async (_label, id) => {
    const { transaction, addCaller, requestFor, failureOf } = setup();
    addCaller("owner");

    const error = await failureOf(requestFor(id, "admin"));

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("locks the workspace first and fails with VF_NOT_FOUND when it is missing", async () => {
    const { transaction, failureOf, requestFor } = setup();

    const error = await failureOf(requestFor(uuidFor("0193a5e1", 1), "admin"));

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
  });

  it("fails with VF_FORBIDDEN when the caller is no longer a member", async () => {
    const { store, transaction, addWorkspace, addMember, requestFor, failureOf, storedRole } =
      setup();
    addWorkspace();
    const target = addMember(1, "viewer");

    const error = await failureOf(requestFor(target.membershipId, "admin"));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(storedRole(target.membershipId)).toBe("viewer");
    expect(store.configChanges).toEqual([]);
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
  });

  it("fails with VF_NOT_FOUND for a membership id of another workspace or none", async () => {
    const { store, addCaller, addWorkspace, addMember, requestFor, failureOf, storedRole } =
      setup();
    addCaller("owner");
    addWorkspace(OTHER_WORKSPACE_ID);
    const foreign = addMember(1, "viewer", { workspaceId: OTHER_WORKSPACE_ID });

    const foreignError = await failureOf(requestFor(foreign.membershipId, "admin"));
    const missingError = await failureOf(requestFor(uuidFor("0193a5e1", 500), "admin"));

    expect(foreignError.code).toBe("VF_NOT_FOUND");
    expect(missingError.code).toBe("VF_NOT_FOUND");
    expect(storedRole(foreign.membershipId)).toBe("viewer");
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_LAST_OWNER when demoting the only owner, and changes nothing", async () => {
    const { store, addCaller, requestFor, failureOf, storedRole } = setup();
    const callerMembership = addCaller("owner");

    const error = await failureOf(requestFor(callerMembership, "admin"));

    expect(error.code).toBe("VF_LAST_OWNER");
    expect(storedRole(callerMembership)).toBe("owner");
    expect(store.memberships.get(callerMembership.value)?.version).toBe(1);
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_FORBIDDEN when an admin gives the owner role", async () => {
    const { store, addCaller, addMember, requestFor, failureOf, storedRole } = setup();
    addCaller("admin");
    const target = addMember(1, "viewer");

    const error = await failureOf(requestFor(target.membershipId, "owner"));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(storedRole(target.membershipId)).toBe("viewer");
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_FORBIDDEN when an admin demotes an owner, even with two owners", async () => {
    const { store, addCaller, addMember, requestFor, failureOf, storedRole } = setup();
    addCaller("admin");
    addMember(1, "owner");
    const secondOwner = addMember(2, "owner");

    const error = await failureOf(requestFor(secondOwner.membershipId, "viewer"));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(storedRole(secondOwner.membershipId)).toBe("owner");
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_VERSION_CONFLICT on a stale version", async () => {
    const { store, addCaller, addMember, requestFor, failureOf, storedRole } = setup();
    addCaller("owner");
    const target = addMember(1, "viewer", { version: 3 });

    const error = await failureOf(requestFor(target.membershipId, "admin", { version: 2 }));

    expect(error.code).toBe("VF_VERSION_CONFLICT");
    expect(storedRole(target.membershipId)).toBe("viewer");
    expect(store.memberships.get(target.membershipId.value)?.version).toBe(3);
    expect(store.configChanges).toEqual([]);
  });

  it("changes the role and records membership.role_changed with field names only", async () => {
    const { store, transaction, changeMemberRole, addCaller, addMember, requestFor } = setup();
    addCaller("owner");
    const target = addMember(1, "viewer", { version: 4 });

    const result = await changeMemberRole.execute(
      requestFor(target.membershipId, "admin", { version: 4 }),
    );

    const stored = store.memberships.get(target.membershipId.value);
    expect(stored?.role.value).toBe("admin");
    expect(stored?.version).toBe(5);
    expect(stored?.updatedAt).toEqual(NOW);
    expect(result).toEqual({
      membershipId: target.membershipId.value,
      userId: target.userId.value,
      role: "admin",
      version: 5,
      joinedAt: T0,
    });
    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.role_changed");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(target.membershipId.value);
    expect(change?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual(["role"]);
    expect(change?.occurredAt).toEqual(NOW);
    expect(change?.summary).not.toMatch(/admin|viewer|@/i);
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });

  it("lets an owner demote another owner when two owners exist", async () => {
    const { changeMemberRole, addCaller, addMember, requestFor, storedRole } = setup();
    addCaller("owner");
    const other = addMember(1, "owner");

    const result = await changeMemberRole.execute(requestFor(other.membershipId, "approver"));

    expect(result.role).toBe("approver");
    expect(storedRole(other.membershipId)).toBe("approver");
  });

  it.each(["approver", "viewer"])(
    "cancels the member's open invites when the new role (%s) cannot manage members",
    async (newRole) => {
      const { store, changeMemberRole, addCaller, addMember, addInviteBy, requestFor } = setup();
      addCaller("owner");
      const target = addMember(1, "admin");
      const planted = addInviteBy(1, target.userId);
      const accepted = addInviteBy(2, target.userId, { accepted: true });

      await changeMemberRole.execute(requestFor(target.membershipId, newRole));

      expect(store.invites.has(planted.value)).toBe(false);
      expect(store.invites.has(accepted.value)).toBe(true);
      expect(store.configChanges.map((change) => change.eventType)).toEqual([
        "membership.role_changed",
        "membership.invite_cancelled",
      ]);
      expect(store.configChanges[1]?.entityId).toBe(planted.value);
      expect(store.configChanges[1]?.actorUserId?.equals(CALLER_ID)).toBe(true);
    },
  );

  it.each(["owner", "admin"])(
    "keeps the member's open invites when the new role (%s) can still manage members",
    async (newRole) => {
      const { store, changeMemberRole, addCaller, addMember, addInviteBy, requestFor } = setup();
      addCaller("owner");
      const target = addMember(1, newRole === "admin" ? "owner" : "admin");
      addMember(2, "owner");
      const invite = addInviteBy(1, target.userId);

      await changeMemberRole.execute(requestFor(target.membershipId, newRole));

      expect(store.invites.has(invite.value)).toBe(true);
      expect(store.configChanges.map((change) => change.eventType)).toEqual([
        "membership.role_changed",
      ]);
    },
  );

  it("ChangeMemberRole deletes the open invites before it records the first event", async () => {
    const { store, transaction, changeMemberRole, addCaller, addMember, addInviteBy, requestFor } =
      setup();
    addCaller("owner");
    const target = addMember(1, "admin");
    addInviteBy(1, target.userId);
    addInviteBy(2, target.userId);
    const log: string[] = [];
    const { repositories } = transaction;
    repositories.invites = recordCalls(repositories.invites, "invites", log);
    repositories.configChanges = recordCalls(repositories.configChanges, "configChanges", log);

    await changeMemberRole.execute(requestFor(target.membershipId, "viewer"));

    // The outbox write takes a lock, so it must come after every row lock (deadlock otherwise).
    expect(log).toEqual([
      "invites.removeOpenCreatedBy",
      "configChanges.record",
      "configChanges.record",
      "configChanges.record",
    ]);
    expect(store.configChanges.map((change) => change.eventType)).toEqual([
      "membership.role_changed",
      "membership.invite_cancelled",
      "membership.invite_cancelled",
    ]);
  });

  it("rolls back the role change when recording the config change fails", async () => {
    const { transaction, changeMemberRole, addCaller, addMember, requestFor, storedRole, store } =
      setup();
    addCaller("owner");
    const target = addMember(1, "viewer");
    transaction.repositories.configChanges.failWith(new Error("db down"));

    await expect(
      changeMemberRole.execute(requestFor(target.membershipId, "admin")),
    ).rejects.toThrow("db down");

    expect(storedRole(target.membershipId)).toBe("viewer");
    expect(store.memberships.get(target.membershipId.value)?.version).toBe(1);
    expect(store.configChanges).toEqual([]);
  });
});
