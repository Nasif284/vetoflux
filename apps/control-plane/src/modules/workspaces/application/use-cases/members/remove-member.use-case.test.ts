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
import { RemoveMemberUseCase } from "./remove-member.use-case.ts";
import type { IRemoveMemberInput } from "../../ports/use-cases/members/remove-member.use-case.port.ts";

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
  const removeMember = new RemoveMemberUseCase({ transaction, clock });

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
    options: { workspaceId?: WorkspaceId; userId?: UserId } = {},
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
        version: 1,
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
    overrides: Partial<IRemoveMemberInput> = {},
  ): IRemoveMemberInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: CALLER_ID,
      membershipId: typeof membershipId === "string" ? membershipId : membershipId.value,
      ip: IP,
      ...overrides,
    };
  }

  async function failureOf(request: IRemoveMemberInput): Promise<DomainError> {
    try {
      await removeMember.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected RemoveMember to fail");
  }

  function isStored(membershipId: MembershipId): boolean {
    return store.memberships.has(membershipId.value);
  }

  return {
    store,
    transaction,
    removeMember,
    addWorkspace,
    addMember,
    addCaller,
    addInviteBy,
    requestFor,
    failureOf,
    isStored,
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

describe("RemoveMember", () => {
  it.each([
    ["text", "not-a-uuid"],
    ["a membership id with a prefix", `mem_${uuidFor("0193a5e1", 1)}`],
  ])("fails with VF_NOT_FOUND for a membership id that is not a UUID (%s)", async (_label, id) => {
    const { transaction, addCaller, requestFor, failureOf } = setup();
    addCaller("owner");

    const error = await failureOf(requestFor(id));

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("locks the workspace first and fails with VF_NOT_FOUND when it is missing", async () => {
    const { transaction, failureOf, requestFor } = setup();

    const error = await failureOf(requestFor(uuidFor("0193a5e1", 1)));

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
  });

  it("fails with VF_FORBIDDEN when the caller is no longer a member", async () => {
    const { store, transaction, addWorkspace, addMember, requestFor, failureOf, isStored } =
      setup();
    addWorkspace();
    const target = addMember(1, "viewer");

    const error = await failureOf(requestFor(target.membershipId));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(isStored(target.membershipId)).toBe(true);
    expect(store.configChanges).toEqual([]);
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
  });

  it("fails with VF_NOT_FOUND for a non-member", async () => {
    const { store, addCaller, addWorkspace, addMember, requestFor, failureOf, isStored } = setup();
    addCaller("owner");
    addWorkspace(OTHER_WORKSPACE_ID);
    const foreign = addMember(1, "viewer", { workspaceId: OTHER_WORKSPACE_ID });

    const foreignError = await failureOf(requestFor(foreign.membershipId));
    const missingError = await failureOf(requestFor(uuidFor("0193a5e1", 500)));

    expect(foreignError.code).toBe("VF_NOT_FOUND");
    expect(missingError.code).toBe("VF_NOT_FOUND");
    expect(isStored(foreign.membershipId)).toBe(true);
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_LAST_OWNER for the only owner", async () => {
    const { store, addCaller, requestFor, failureOf, isStored } = setup();
    const callerMembership = addCaller("owner");

    const error = await failureOf(requestFor(callerMembership));

    expect(error.code).toBe("VF_LAST_OWNER");
    expect(isStored(callerMembership)).toBe(true);
    expect(store.configChanges).toEqual([]);
  });

  it("fails with VF_FORBIDDEN when an admin removes an owner", async () => {
    const { store, addCaller, addMember, requestFor, failureOf, isStored } = setup();
    addCaller("admin");
    const owner = addMember(1, "owner");

    const error = await failureOf(requestFor(owner.membershipId));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(isStored(owner.membershipId)).toBe(true);
    expect(store.configChanges).toEqual([]);
  });

  it("lets an admin remove themselves", async () => {
    const { removeMember, addCaller, addMember, requestFor, isStored } = setup();
    const callerMembership = addCaller("admin");
    addMember(1, "owner");

    await removeMember.execute(requestFor(callerMembership));

    expect(isStored(callerMembership)).toBe(false);
  });

  it("lets an owner remove another owner when two owners exist", async () => {
    const { removeMember, addCaller, addMember, requestFor, isStored } = setup();
    addCaller("owner");
    const other = addMember(1, "owner");

    await removeMember.execute(requestFor(other.membershipId));

    expect(isStored(other.membershipId)).toBe(false);
  });

  it("removes the membership and records membership.removed", async () => {
    const { store, transaction, removeMember, addCaller, addMember, requestFor, isStored } =
      setup();
    const callerMembership = addCaller("owner");
    const target = addMember(1, "viewer");
    const bystander = addMember(2, "approver");

    await expect(removeMember.execute(requestFor(target.membershipId))).resolves.toBeUndefined();

    expect(isStored(target.membershipId)).toBe(false);
    expect(isStored(callerMembership)).toBe(true);
    expect(isStored(bystander.membershipId)).toBe(true);
    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.removed");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(target.membershipId.value);
    expect(change?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual([]);
    expect(change?.occurredAt).toEqual(NOW);
    expect(change?.summary).not.toMatch(/owner|admin|approver|viewer|@/i);
    expect(transaction.repositories.workspaces.lockedIds).toEqual([WORKSPACE_ID.value]);
    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });

  it("cancels the removed member's open invites in this workspace and records each", async () => {
    const { store, removeMember, addCaller, addMember, addInviteBy, requestFor } = setup();
    addCaller("owner");
    addWorkspace2(store);
    const target = addMember(1, "admin");
    const planted = addInviteBy(1, target.userId);
    const accepted = addInviteBy(2, target.userId, { accepted: true });
    const callersOwn = addInviteBy(3, CALLER_ID);
    const elsewhere = addInviteBy(4, target.userId, { workspaceId: OTHER_WORKSPACE_ID });

    await removeMember.execute(requestFor(target.membershipId));

    expect(store.invites.has(planted.value)).toBe(false);
    expect(store.invites.has(accepted.value)).toBe(true);
    expect(store.invites.has(callersOwn.value)).toBe(true);
    expect(store.invites.has(elsewhere.value)).toBe(true);
    expect(store.configChanges.map((change) => change.eventType)).toEqual([
      "membership.removed",
      "membership.invite_cancelled",
    ]);
    const cancelled = store.configChanges[1];
    expect(cancelled?.entityType).toBe("invite");
    expect(cancelled?.entityId).toBe(planted.value);
    expect(cancelled?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(cancelled?.actorIp).toBe(IP);
    expect(cancelled?.summary).not.toMatch(/owner|admin|approver|viewer|@/i);
  });

  it("RemoveMember deletes the open invites before it records the first event", async () => {
    const { store, transaction, removeMember, addCaller, addMember, addInviteBy, requestFor } =
      setup();
    addCaller("owner");
    const target = addMember(1, "admin");
    addInviteBy(1, target.userId);
    addInviteBy(2, target.userId);
    const log: string[] = [];
    const { repositories } = transaction;
    repositories.invites = recordCalls(repositories.invites, "invites", log);
    repositories.configChanges = recordCalls(repositories.configChanges, "configChanges", log);

    await removeMember.execute(requestFor(target.membershipId));

    // The outbox write takes a lock, so it must come after every row lock (deadlock otherwise).
    expect(log).toEqual([
      "invites.removeOpenCreatedBy",
      "configChanges.record",
      "configChanges.record",
      "configChanges.record",
    ]);
    expect(store.configChanges.map((change) => change.eventType)).toEqual([
      "membership.removed",
      "membership.invite_cancelled",
      "membership.invite_cancelled",
    ]);
  });

  it("rolls back the removal when recording the config change fails", async () => {
    const { store, transaction, removeMember, addCaller, addMember, requestFor, isStored } =
      setup();
    addCaller("owner");
    const target = addMember(1, "viewer");
    transaction.repositories.configChanges.failWith(new Error("db down"));

    await expect(removeMember.execute(requestFor(target.membershipId))).rejects.toThrow("db down");

    expect(isStored(target.membershipId)).toBe(true);
    expect(store.configChanges).toEqual([]);
  });
});

function addWorkspace2(store: InMemoryWorkspacesStore): void {
  const workspace = Workspace.create({
    id: OTHER_WORKSPACE_ID,
    slug: WorkspaceSlug.create("other-0002"),
    name: WorkspaceName.create("Other"),
    timeZone: TimeZone.create("UTC"),
    createdBy: CALLER_ID,
    now: T0,
  });
  store.workspaces.set(workspace.id.value, workspace);
}
