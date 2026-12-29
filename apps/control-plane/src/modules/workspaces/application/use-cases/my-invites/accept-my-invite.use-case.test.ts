import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryUserDirectory } from "../../../../../../test/fakes/workspaces/services/in-memory-user-directory.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { RedeemInviteUseCase } from "../invites/redeem-invite.use-case.ts";
import { AcceptMyInviteUseCase } from "./accept-my-invite.use-case.ts";
import type { IAcceptMyInviteInput } from "../../ports/use-cases/my-invites/accept-my-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const CALLER_EMAIL = "invitee@example.com";
const OTHER_EMAIL = "someone-else@example.com";
const IP = "203.0.113.7";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const UNKNOWN_UUID = "0193a5e3-7b1c-7d2e-8f3a-0000000000ff";
const EXISTING_MEMBERSHIP_UUID = "0193a5e1-7b1c-7d2e-8f3a-000000000001";

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const acceptMyInvite = new AcceptMyInviteUseCase({
    transaction,
    users,
    clock,
    redeemInvite: new RedeemInviteUseCase({ ids }),
  });

  function addProfile(userId: UserId, email: string): void {
    const profile = { userId, email: EmailAddress.create(email), displayName: "Display Name" };
    users.add(profile);
    transaction.repositories.myInvites.addProfile(profile);
  }

  function addWorkspace(status: "active" | "suspended" | "archived" = "active"): void {
    const created = Workspace.create({
      id: WORKSPACE_ID,
      slug: WorkspaceSlug.create("acme"),
      name: WorkspaceName.create("Acme"),
      timeZone: TimeZone.create("UTC"),
      createdBy: INVITER_ID,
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
  }

  function addInvite(
    options: {
      role?: string;
      expiresAt?: Date;
      acceptedBy?: UserId;
      email?: string;
    } = {},
  ): Invite {
    const acceptedBy = options.acceptedBy ?? null;
    const invite = Invite.restore({
      id: InviteId.create(INVITE_UUID),
      workspaceId: WORKSPACE_ID,
      email: EmailAddress.create(options.email ?? CALLER_EMAIL),
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: tokens.create().hash,
      createdBy: INVITER_ID,
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt: acceptedBy === null ? null : T0,
      acceptedBy,
    });
    store.invites.set(invite.id.value, invite);
    return invite;
  }

  function addMembership(role: string): Membership {
    const membership = Membership.restore({
      id: MembershipId.create(EXISTING_MEMBERSHIP_UUID),
      workspaceId: WORKSPACE_ID,
      userId: CALLER_ID,
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
    return membership;
  }

  function arrange(options: Parameters<typeof addInvite>[0] = {}): Invite {
    addWorkspace();
    addProfile(CALLER_ID, CALLER_EMAIL);
    return addInvite(options);
  }

  function requestFor(overrides: Partial<IAcceptMyInviteInput> = {}): IAcceptMyInviteInput {
    return { userId: CALLER_ID, inviteId: INVITE_UUID, ip: IP, ...overrides };
  }

  async function failureOf(request: IAcceptMyInviteInput): Promise<DomainError> {
    try {
      await acceptMyInvite.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected AcceptMyInvite to fail");
  }

  function storedInvite(): Invite {
    const invite = store.invites.get(INVITE_UUID);
    if (invite === undefined) {
      throw new Error("the invite is not stored");
    }
    return invite;
  }

  return {
    store,
    transaction,
    ids,
    acceptMyInvite,
    addProfile,
    addWorkspace,
    addInvite,
    addMembership,
    arrange,
    requestFor,
    failureOf,
    storedInvite,
  };
}

describe("AcceptMyInvite", () => {
  it("fails with VF_NOT_FOUND for an invite of another email, with the same error as an unknown id", async () => {
    const { store, addWorkspace, addProfile, addInvite, requestFor, failureOf, storedInvite } =
      setup();
    addWorkspace();
    addProfile(CALLER_ID, CALLER_EMAIL);
    addInvite({ email: OTHER_EMAIL });
    const before = store.snapshot();

    const otherEmail = await failureOf(requestFor());
    const unknown = await failureOf(requestFor({ inviteId: UNKNOWN_UUID }));
    const malformed = await failureOf(requestFor({ inviteId: "not-a-uuid" }));

    expect(otherEmail.code).toBe("VF_NOT_FOUND");
    expect(unknown.code).toBe(otherEmail.code);
    expect(unknown.message).toBe(otherEmail.message);
    expect(malformed.code).toBe(otherEmail.code);
    expect(malformed.message).toBe(otherEmail.message);
    expect(store.snapshot()).toEqual(before);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("fails with VF_NOT_FOUND for an invite accepted by the caller who is no longer a member", async () => {
    const { store, arrange, requestFor, failureOf } = setup();
    arrange({ acceptedBy: CALLER_ID });
    const before = store.snapshot();

    const error = await failureOf(requestFor());

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
    expect(store.configChanges).toEqual([]);
  });

  it.each(["suspended", "archived"] as const)(
    "fails with VF_NOT_FOUND when the workspace is not active",
    async (status) => {
      const { store, addWorkspace, addProfile, addInvite, requestFor, failureOf, storedInvite } =
        setup();
      addWorkspace(status);
      addProfile(CALLER_ID, CALLER_EMAIL);
      addInvite();
      const before = store.snapshot();

      const error = await failureOf(requestFor());

      expect(error.code).toBe("VF_NOT_FOUND");
      expect(store.snapshot()).toEqual(before);
      expect(store.memberships.size).toBe(0);
      expect(storedInvite().isAccepted()).toBe(false);
    },
  );

  it("fails with VF_INVITE_EXPIRED for an expired invite and writes nothing", async () => {
    const { store, arrange, requestFor, failureOf, storedInvite } = setup();
    arrange({ expiresAt: NOW });
    const before = store.snapshot();

    const error = await failureOf(requestFor());

    expect(error.code).toBe("VF_INVITE_EXPIRED");
    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
    expect(store.configChanges).toEqual([]);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("is idempotent: a second accept returns the same role and adds nothing", async () => {
    const { store, acceptMyInvite, arrange, requestFor } = setup();
    arrange({ role: "approver" });

    const first = await acceptMyInvite.execute(requestFor());
    const afterFirst = store.snapshot();
    const second = await acceptMyInvite.execute(requestFor());

    expect(first).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(second).toEqual(first);
    expect(store.snapshot()).toEqual(afterFirst);
    expect(store.memberships.size).toBe(1);
    expect(store.configChanges).toHaveLength(1);
  });

  it("adds the membership and records membership.added", async () => {
    const { store, transaction, ids, acceptMyInvite, arrange, requestFor, storedInvite } = setup();
    const invite = arrange({ role: "approver" });

    const result = await acceptMyInvite.execute(requestFor());

    expect(result).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(store.memberships.size).toBe(1);
    const membership = [...store.memberships.values()][0];
    expect(membership?.id.value).toBe(ids.issued[0]);
    expect(membership?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(membership?.userId.equals(CALLER_ID)).toBe(true);
    expect(membership?.role.value).toBe("approver");
    expect(membership?.invitedBy?.equals(INVITER_ID)).toBe(true);
    expect(membership?.createdAt).toEqual(NOW);
    const accepted = storedInvite();
    expect(accepted.isAccepted()).toBe(true);
    expect(accepted.acceptedAt).toEqual(NOW);
    expect(accepted.acceptedBy?.equals(CALLER_ID)).toBe(true);

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.added");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(ids.issued[0]);
    expect(change?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual(["role"]);
    expect(change?.occurredAt).toEqual(NOW);
    expect(JSON.stringify(change)).not.toContain(CALLER_EMAIL);

    expect(transaction.usersSeen).toHaveLength(1);
    expect(transaction.usersSeen[0]?.equals(CALLER_ID)).toBe(true);
    expect(transaction.inviteTokensSeen).toHaveLength(1);
    expect(transaction.inviteTokensSeen[0]?.[0].equals(CALLER_ID)).toBe(true);
    expect(transaction.inviteTokensSeen[0]?.[1].toBytes()).toEqual(invite.tokenHash.toBytes());
    expect(transaction.workspacesSeen).toEqual([]);
  });
});
