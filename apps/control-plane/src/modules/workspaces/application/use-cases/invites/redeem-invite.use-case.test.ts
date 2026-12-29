import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { RedeemInviteUseCase } from "./redeem-invite.use-case.ts";
import type { IRedeemInviteResult } from "../../ports/use-cases/invites/redeem-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const REDEEMER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const INVITED_EMAIL = EmailAddress.create("invitee@example.com");
const IP = "203.0.113.7";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const EXISTING_MEMBERSHIP_UUID = "0193a5e1-7b1c-7d2e-8f3a-000000000001";
const TOKEN_HASH = TokenHash.create(new Uint8Array(32).fill(7));

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const ids = new SequentialIdGenerator();
  const redeemInvite = new RedeemInviteUseCase({ ids });

  function addInvite(options: { role?: string; expiresAt?: Date } = {}): Invite {
    const invite = Invite.restore({
      id: InviteId.create(INVITE_UUID),
      workspaceId: WORKSPACE_ID,
      email: INVITED_EMAIL,
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: TOKEN_HASH,
      createdBy: INVITER_ID,
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt: null,
      acceptedBy: null,
    });
    store.invites.set(invite.id.value, invite);
    return invite;
  }

  function addMembership(role: string): Membership {
    const membership = Membership.restore({
      id: MembershipId.create(EXISTING_MEMBERSHIP_UUID),
      workspaceId: WORKSPACE_ID,
      userId: REDEEMER_ID,
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
    return membership;
  }

  function redeem(invite: Invite): Promise<IRedeemInviteResult> {
    return transaction.asInviteToken(REDEEMER_ID, TOKEN_HASH, (repositories) =>
      redeemInvite.execute({
        invite,
        userId: REDEEMER_ID,
        userEmail: INVITED_EMAIL,
        ip: IP,
        now: NOW,
        repositories,
      }),
    );
  }

  function storedInvite(): Invite {
    const invite = store.invites.get(INVITE_UUID);
    if (invite === undefined) {
      throw new Error("the invite is not stored");
    }
    return invite;
  }

  return { store, ids, addInvite, addMembership, redeem, storedInvite };
}

describe("RedeemInvite", () => {
  it("fails with VF_INVITE_EXPIRED for an expired invite and writes nothing", async () => {
    const { store, addInvite, redeem, storedInvite } = setup();
    const invite = addInvite({ expiresAt: NOW });
    const before = store.snapshot();

    const failure = await redeem(invite).then(
      () => null,
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(DomainError);
    expect((failure as DomainError).code).toBe("VF_INVITE_EXPIRED");
    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
    expect(store.configChanges).toEqual([]);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("when already a member: marks the invite accepted, returns the existing role, adds no membership and records no event", async () => {
    const { store, addInvite, addMembership, redeem, storedInvite } = setup();
    const invite = addInvite({ role: "admin" });
    const existing = addMembership("approver");

    const result = await redeem(invite);

    expect(result).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(store.memberships.size).toBe(1);
    expect(store.memberships.get(existing.id.value)).toBe(existing);
    expect(existing.role.value).toBe("approver");
    expect(existing.version).toBe(1);
    expect(store.configChanges).toEqual([]);
    expect(storedInvite().isAccepted()).toBe(true);
    expect(storedInvite().acceptedBy?.equals(REDEEMER_ID)).toBe(true);
  });

  it("adds the membership with the invite's role and invited_by, marks the invite accepted, records membership.added", async () => {
    const { store, ids, addInvite, redeem, storedInvite } = setup();
    const invite = addInvite({ role: "approver" });

    const result = await redeem(invite);

    expect(result).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(store.memberships.size).toBe(1);
    const membership = [...store.memberships.values()][0];
    expect(membership?.id.value).toBe(ids.issued[0]);
    expect(membership?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(membership?.userId.equals(REDEEMER_ID)).toBe(true);
    expect(membership?.role.value).toBe("approver");
    expect(membership?.invitedBy?.equals(INVITER_ID)).toBe(true);
    expect(membership?.createdAt).toEqual(NOW);
    expect(storedInvite().isAccepted()).toBe(true);
    expect(storedInvite().acceptedAt).toEqual(NOW);
    expect(storedInvite().acceptedBy?.equals(REDEEMER_ID)).toBe(true);

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.added");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(ids.issued[0]);
    expect(change?.actorUserId?.equals(REDEEMER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual(["role"]);
    expect(change?.occurredAt).toEqual(NOW);
  });
});
