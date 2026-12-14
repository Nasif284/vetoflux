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
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { AcceptInviteUseCase } from "./accept-invite.use-case.ts";
import type { AcceptInviteInput } from "../../ports/use-cases/invites/accept-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const ACCEPTER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
const INVITED_EMAIL = "invitee@example.com";
const OTHER_EMAIL = "someone-else@example.com";
const IP = "203.0.113.7";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const EXISTING_MEMBERSHIP_UUID = "0193a5e1-7b1c-7d2e-8f3a-000000000001";

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const acceptInvite = new AcceptInviteUseCase({ transaction, users, tokens, ids, clock });

  function addProfile(userId: UserId, email: string): void {
    users.add({ userId, email: EmailAddress.create(email), displayName: "Display Name" });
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

  /** Issues a token and stores an open invite for it; the caller can accept it by default. */
  function addInvite(
    options: {
      role?: string;
      expiresAt?: Date;
      acceptedAt?: Date | null;
      email?: string;
      store?: boolean;
    } = {},
  ): { invite: Invite; token: string } {
    const issued = tokens.create();
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(INVITE_UUID),
      workspaceId: WORKSPACE_ID,
      email: EmailAddress.create(options.email ?? INVITED_EMAIL),
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: issued.hash,
      createdBy: INVITER_ID,
      createdAt: T0,
      expiresAt: options.expiresAt ?? new Date("2026-12-15T10:00:00Z"),
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : OTHER_USER_ID,
    });
    if (options.store !== false) {
      store.invites.set(invite.id.value, invite);
    }
    return { invite, token: issued.value };
  }

  function addMembership(role: string): Membership {
    const membership = Membership.restore({
      id: MembershipId.create(EXISTING_MEMBERSHIP_UUID),
      workspaceId: WORKSPACE_ID,
      userId: ACCEPTER_ID,
      role: Role.create(role),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
    return membership;
  }

  /** The common case: active workspace and a signed-in user whose email is the invited one. */
  function arrange(options: Parameters<typeof addInvite>[0] = {}) {
    addWorkspace();
    addProfile(ACCEPTER_ID, INVITED_EMAIL);
    return addInvite(options);
  }

  function requestFor(
    token: string,
    overrides: Partial<AcceptInviteInput> = {},
  ): AcceptInviteInput {
    return { userId: ACCEPTER_ID, token, ip: IP, ...overrides };
  }

  async function failureOf(request: AcceptInviteInput): Promise<DomainError> {
    try {
      await acceptInvite.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected AcceptInvite to fail");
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
    users,
    tokens,
    ids,
    acceptInvite,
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

describe("AcceptInvite", () => {
  it.each([
    ["empty", ""],
    ["44 characters long", "a".repeat(44)],
  ])(
    "fails with VF_TOKEN_INVALID for a token that is %s, before any lookup or transaction",
    async (_label, token) => {
      const { store, transaction, users, arrange, requestFor, failureOf } = setup();
      arrange();
      users.failWith(new Error("the profile must not be looked up"));
      const before = store.snapshot();

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_TOKEN_INVALID");
      expect(transaction.inviteTokensSeen).toEqual([]);
      expect(store.snapshot()).toEqual(before);
    },
  );

  it("fails with VF_TOKEN_INVALID for an unknown token, and writes nothing", async () => {
    const { store, arrange, requestFor, failureOf, storedInvite } = setup();
    arrange();
    const before = store.snapshot();

    const error = await failureOf(requestFor("never-issued-token"));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.snapshot()).toEqual(before);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("fails with VF_TOKEN_INVALID for a cancelled (deleted) invite, and writes nothing", async () => {
    const { store, arrange, requestFor, failureOf } = setup();
    const { token } = arrange({ store: false });
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
  });

  it("fails with VF_TOKEN_INVALID for a used (accepted) invite, and writes nothing", async () => {
    const { store, arrange, requestFor, failureOf } = setup();
    const { token } = arrange({ acceptedAt: new Date("2026-12-08T12:00:00Z") });
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
    expect(store.configChanges).toEqual([]);
  });

  it.each([
    ["long ago", new Date("2026-12-08T08:30:00Z")],
    ["exactly at expires_at", NOW],
  ])(
    "fails with VF_INVITE_EXPIRED for an invite that expired %s, and writes nothing",
    async (_label, expiresAt) => {
      const { store, arrange, requestFor, failureOf, storedInvite } = setup();
      const { token } = arrange({ expiresAt });
      const before = store.snapshot();

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_INVITE_EXPIRED");
      expect(store.snapshot()).toEqual(before);
      expect(store.memberships.size).toBe(0);
      expect(storedInvite().isAccepted()).toBe(false);
    },
  );

  it("fails with VF_FORBIDDEN for a different email without naming the invited address, and keeps the invite usable", async () => {
    const { store, acceptInvite, addProfile, arrange, requestFor, failureOf, storedInvite } =
      setup();
    const { token } = arrange();
    addProfile(OTHER_USER_ID, OTHER_EMAIL);
    const before = store.snapshot();

    const error = await failureOf(requestFor(token, { userId: OTHER_USER_ID }));

    expect(error.code).toBe("VF_FORBIDDEN");
    expect(error.message).not.toContain(INVITED_EMAIL);
    expect(store.snapshot()).toEqual(before);
    expect(storedInvite().isAccepted()).toBe(false);

    const result = await acceptInvite.execute(requestFor(token));

    expect(result.workspaceId).toBe(WORKSPACE_ID.value);
    expect(store.memberships.size).toBe(1);
  });

  it.each(["suspended", "archived"] as const)(
    "fails with VF_TOKEN_INVALID when the workspace is %s, and writes nothing",
    async (status) => {
      const { store, addWorkspace, addProfile, addInvite, requestFor, failureOf, storedInvite } =
        setup();
      addWorkspace(status);
      addProfile(ACCEPTER_ID, INVITED_EMAIL);
      const { token } = addInvite();
      const before = store.snapshot();

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_TOKEN_INVALID");
      expect(store.snapshot()).toEqual(before);
      expect(store.memberships.size).toBe(0);
      expect(storedInvite().isAccepted()).toBe(false);
    },
  );

  it("fails with VF_TOKEN_INVALID when the workspace no longer exists", async () => {
    const { store, addProfile, addInvite, requestFor, failureOf } = setup();
    addProfile(ACCEPTER_ID, INVITED_EMAIL);
    const { token } = addInvite();
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_UNAUTHENTICATED when the caller's profile is gone, and writes nothing", async () => {
    const { store, transaction, addWorkspace, addInvite, requestFor, failureOf, storedInvite } =
      setup();
    addWorkspace();
    const { token } = addInvite();
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_UNAUTHENTICATED");
    expect(transaction.inviteTokensSeen).toEqual([]);
    expect(store.snapshot()).toEqual(before);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("when already a member, marks the invite accepted and returns the existing role without any other change", async () => {
    const { store, acceptInvite, arrange, addMembership, requestFor, storedInvite } = setup();
    const { token } = arrange({ role: "admin" });
    const existing = addMembership("approver");

    const result = await acceptInvite.execute(requestFor(token));

    expect(result).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(store.memberships.size).toBe(1);
    const membership = store.memberships.get(existing.id.value);
    expect(membership).toBe(existing);
    expect(membership?.role.value).toBe("approver");
    expect(membership?.version).toBe(1);
    expect(store.configChanges).toEqual([]);
    expect(storedInvite().isAccepted()).toBe(true);
    expect(storedInvite().acceptedBy?.equals(ACCEPTER_ID)).toBe(true);
  });

  it("adds the membership with the invite's role and inviter, and marks the invite accepted", async () => {
    const { store, ids, acceptInvite, arrange, requestFor, storedInvite } = setup();
    const { token } = arrange({ role: "approver" });

    const result = await acceptInvite.execute(requestFor(token));

    expect(result).toEqual({ workspaceId: WORKSPACE_ID.value, role: "approver" });
    expect(store.memberships.size).toBe(1);
    const membership = [...store.memberships.values()][0];
    expect(membership?.id.value).toBe(ids.issued[0]);
    expect(membership?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(membership?.userId.equals(ACCEPTER_ID)).toBe(true);
    expect(membership?.role.value).toBe("approver");
    expect(membership?.invitedBy?.equals(INVITER_ID)).toBe(true);
    expect(membership?.createdAt).toEqual(NOW);
    expect(membership?.version).toBe(1);
    const invite = storedInvite();
    expect(invite.isAccepted()).toBe(true);
    expect(invite.acceptedAt).toEqual(NOW);
    expect(invite.acceptedBy?.equals(ACCEPTER_ID)).toBe(true);
  });

  it("records membership.added with ids and field names only", async () => {
    const { store, ids, acceptInvite, arrange, requestFor } = setup();
    const { token } = arrange();

    await acceptInvite.execute(requestFor(token));

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.added");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(ids.issued[0]);
    expect(change?.actorUserId?.equals(ACCEPTER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual(["role"]);
    expect(change?.summary).not.toBe("");
    expect(change?.occurredAt).toEqual(NOW);
    // Security: the audit event carries neither the email nor the token.
    const json = JSON.stringify(change);
    expect(json).not.toContain(INVITED_EMAIL);
    expect(json).not.toContain("@");
    expect(json).not.toContain(token);
  });

  it("fails a second accept with the same token with VF_TOKEN_INVALID", async () => {
    const { store, acceptInvite, arrange, requestFor, failureOf } = setup();
    const { token } = arrange();
    await acceptInvite.execute(requestFor(token));
    const afterFirst = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(store.snapshot()).toEqual(afterFirst);
    expect(store.memberships.size).toBe(1);
    expect(store.configChanges).toHaveLength(1);
  });

  it("rolls back the membership and the accept when the event cannot be recorded", async () => {
    const { store, transaction, acceptInvite, arrange, requestFor, storedInvite } = setup();
    const { token } = arrange();
    const before = store.snapshot();
    transaction.repositories.configChanges.failWith(new Error("db down"));

    await expect(acceptInvite.execute(requestFor(token))).rejects.toThrow("db down");

    expect(store.snapshot()).toEqual(before);
    expect(store.memberships.size).toBe(0);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("accepts when the signed-in email differs only in case", async () => {
    const { store, acceptInvite, addWorkspace, addProfile, addInvite, requestFor } = setup();
    addWorkspace();
    addProfile(ACCEPTER_ID, "Invitee@Example.COM");
    const { token } = addInvite();

    const result = await acceptInvite.execute(requestFor(token));

    expect(result.workspaceId).toBe(WORKSPACE_ID.value);
    expect(store.memberships.size).toBe(1);
  });

  it("runs inside asInviteToken with the caller and the token's hash, never asWorkspace", async () => {
    const { transaction, acceptInvite, arrange, requestFor } = setup();
    const { invite, token } = arrange();

    await acceptInvite.execute(requestFor(token));

    expect(transaction.inviteTokensSeen).toHaveLength(1);
    expect(transaction.inviteTokensSeen[0]?.[0].equals(ACCEPTER_ID)).toBe(true);
    expect(transaction.inviteTokensSeen[0]?.[1].toBytes()).toEqual(invite.tokenHash.toBytes());
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("does not put the token in its result", async () => {
    const { acceptInvite, arrange, requestFor } = setup();
    const { token } = arrange();

    const result = await acceptInvite.execute(requestFor(token));

    expect(Object.keys(result).sort()).toEqual(["role", "workspaceId"]);
    expect(JSON.stringify(result)).not.toContain(token);
  });
});
