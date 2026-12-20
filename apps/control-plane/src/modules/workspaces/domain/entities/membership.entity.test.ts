import { describe, expect, it } from "vitest";
import { DomainError } from "@vetoflux/errors";
import { EmailAddress } from "../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { InviteId } from "../value-objects/invite-id.value-object.ts";
import { InviteRole } from "../value-objects/invite-role.value-object.ts";
import { MembershipId } from "../value-objects/membership-id.value-object.ts";
import { Role } from "../value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { Invite } from "./invite.entity.ts";
import { Membership } from "./membership.entity.ts";

const T0 = new Date("2026-12-08T10:00:00Z");

function baseInput() {
  return {
    id: MembershipId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
    now: T0,
  };
}

function restoreInput() {
  return {
    id: MembershipId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    userId: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
    role: Role.create("approver"),
    invitedBy: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f93") as UserId | null,
    createdAt: new Date("2026-12-01T08:00:00Z"),
    updatedAt: new Date("2026-12-04T09:00:00Z"),
    version: 6,
  };
}

describe("Membership", () => {
  it("grantOwner makes the user an owner who was not invited", () => {
    const membership = Membership.grantOwner(baseInput());
    expect(membership.id.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");
    expect(membership.workspaceId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(membership.userId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
    expect(membership.role.value).toBe("owner");
    expect(membership.invitedBy).toBeNull();
    expect(membership.createdAt.toISOString()).toBe(T0.toISOString());
    expect(membership.updatedAt.toISOString()).toBe(T0.toISOString());
    expect(membership.version).toBe(1);
  });

  it("restore keeps every stored field", () => {
    const input = restoreInput();
    const membership = Membership.restore(input);
    expect(membership.id.equals(input.id)).toBe(true);
    expect(membership.workspaceId.equals(input.workspaceId)).toBe(true);
    expect(membership.userId.equals(input.userId)).toBe(true);
    expect(membership.role.value).toBe("approver");
    expect(membership.invitedBy?.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f93");
    expect(membership.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(membership.updatedAt.toISOString()).toBe("2026-12-04T09:00:00.000Z");
    expect(membership.version).toBe(6);
  });

  it("restore keeps a null invitedBy", () => {
    const membership = Membership.restore({ ...restoreInput(), invitedBy: null });
    expect(membership.invitedBy).toBeNull();
  });

  it("changeRole sets the new role and the update time and keeps the rest", () => {
    const membership = Membership.restore(restoreInput());
    const later = new Date("2026-12-08T11:00:00Z");

    membership.changeRole(Role.create("viewer"), later);

    expect(membership.role.value).toBe("viewer");
    expect(membership.updatedAt.toISOString()).toBe(later.toISOString());
    expect(membership.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(membership.invitedBy?.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f93");
  });

  it("changeRole leaves the version to the repository", () => {
    const membership = Membership.restore(restoreInput());
    membership.changeRole(Role.create("admin"), new Date("2026-12-08T11:00:00Z"));
    expect(membership.version).toBe(6);
  });

  it("changeRole does not keep a reference to the date it is given", () => {
    const membership = Membership.restore(restoreInput());
    const later = new Date("2026-12-08T11:00:00Z");
    membership.changeRole(Role.create("admin"), later);
    later.setFullYear(1999);
    expect(membership.updatedAt.toISOString()).toBe("2026-12-08T11:00:00.000Z");
  });

  it("does not keep a reference to the date it was granted with", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const membership = Membership.grantOwner({ ...baseInput(), now });
    now.setFullYear(1999);
    expect(membership.createdAt.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(membership.updatedAt.toISOString()).toBe("2026-12-08T10:00:00.000Z");
  });

  it("date getters return copies that callers cannot use to change state", () => {
    const membership = Membership.restore(restoreInput());
    const created = membership.createdAt;
    const updated = membership.updatedAt;

    created.setFullYear(1999);
    updated.setFullYear(1999);

    expect(membership.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(membership.updatedAt.toISOString()).toBe("2026-12-04T09:00:00.000Z");
  });

  it("restore does not keep references to the dates it is given", () => {
    const input = restoreInput();
    const membership = Membership.restore(input);

    input.createdAt.setFullYear(1999);
    input.updatedAt.setFullYear(1999);

    expect(membership.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(membership.updatedAt.toISOString()).toBe("2026-12-04T09:00:00.000Z");
  });
});

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

describe("Membership.fromInvite", () => {
  const ADA = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
  const OTHER_USER = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f94");
  const ADMIN = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f93");
  const MEMBERSHIP_ID = MembershipId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");

  function openInvite(): Invite {
    return Invite.issue({
      id: InviteId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
      workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
      email: EmailAddress.create("ada@example.com"),
      role: InviteRole.create("approver"),
      tokenHash: TokenHash.create(new Uint8Array(32).fill(7)),
      createdBy: ADMIN,
      now: T0,
    });
  }

  function acceptedInvite(): Invite {
    const invite = openInvite();
    invite.accept({
      userId: ADA,
      userEmail: EmailAddress.create("ada@example.com"),
      now: new Date("2026-12-09T10:00:00Z"),
    });
    return invite;
  }

  it("builds the membership the accepted invite grants", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const membership = Membership.fromInvite({
      id: MEMBERSHIP_ID,
      invite: acceptedInvite(),
      userId: ADA,
      now,
    });
    expect(membership.id.equals(MEMBERSHIP_ID)).toBe(true);
    expect(membership.workspaceId.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(membership.userId.equals(ADA)).toBe(true);
    expect(membership.role.value).toBe("approver");
    expect(membership.invitedBy?.equals(ADMIN)).toBe(true);
    expect(membership.createdAt.toISOString()).toBe(now.toISOString());
    expect(membership.updatedAt.toISOString()).toBe(now.toISOString());
    expect(membership.version).toBe(1);
  });

  it("does not keep a reference to the date it is given", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const membership = Membership.fromInvite({
      id: MEMBERSHIP_ID,
      invite: acceptedInvite(),
      userId: ADA,
      now,
    });
    now.setFullYear(1999);
    expect(membership.createdAt.toISOString()).toBe("2026-12-09T10:00:00.000Z");
    expect(membership.updatedAt.toISOString()).toBe("2026-12-09T10:00:00.000Z");
  });

  it("refuses an invite that has not been accepted with VF_INTERNAL", () => {
    const error = thrown(() =>
      Membership.fromInvite({ id: MEMBERSHIP_ID, invite: openInvite(), userId: ADA, now: T0 }),
    );
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_INTERNAL");
  });

  it("refuses an invite that was accepted by a different user with VF_INTERNAL", () => {
    const error = thrown(() =>
      Membership.fromInvite({
        id: MEMBERSHIP_ID,
        invite: acceptedInvite(),
        userId: OTHER_USER,
        now: T0,
      }),
    );
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_INTERNAL");
  });
});
