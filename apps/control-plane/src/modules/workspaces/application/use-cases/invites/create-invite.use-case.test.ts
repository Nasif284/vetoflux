import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { InMemoryUserDirectory } from "../../../../../../test/fakes/workspaces/services/in-memory-user-directory.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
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
import { CreateInviteUseCase } from "./create-invite.use-case.ts";
import type { CreateInviteInput } from "../../ports/use-cases/invites/create-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CALLER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const IP = "203.0.113.7";
const WORKSPACE_NAME = "Acme";
const INVITER_NAME = "Ines Inviter";
const EMAIL = "new.person@example.com";
const KEY = "key-0001";
const SETTINGS = {
  dashboardOrigin: "https://app.vetoflux.test",
  invitePath: "/invite",
  inviteLimitPerHour: 20,
};

function hashOf(byte: number): Uint8Array {
  return new Uint8Array(32).fill(byte);
}

function uuidFor(prefix: string, n: number): string {
  return `${prefix}-7b1c-7d2e-8f3a-${n.toString(16).padStart(12, "0")}`;
}

function scopeFor(workspaceId: WorkspaceId): string {
  return `POST /workspaces/${workspaceId.value}/invites`;
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const users = new InMemoryUserDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const ids = new SequentialIdGenerator();
  const createInvite = new CreateInviteUseCase({
    transaction,
    users,
    tokens,
    ids,
    clock,
    settings: SETTINGS,
  });

  users.add({
    userId: CALLER_ID,
    email: EmailAddress.create("ines@example.com"),
    displayName: INVITER_NAME,
  });

  function addWorkspace(id: WorkspaceId = WORKSPACE_ID): void {
    const workspace = Workspace.restore(
      restoreFieldsOf(
        Workspace.create({
          id,
          slug: WorkspaceSlug.create(`acme-${id.value.slice(-4)}`),
          name: WorkspaceName.create(WORKSPACE_NAME),
          timeZone: TimeZone.create("UTC"),
          createdBy: CALLER_ID,
          now: T0,
        }),
      ),
    );
    store.workspaces.set(workspace.id.value, workspace);
  }

  function addMember(n: number, email: string): void {
    const userId = UserId.create(uuidFor("0193a5e2", n));
    const membershipId = MembershipId.create(uuidFor("0193a5e1", n));
    store.memberships.set(
      membershipId.value,
      Membership.restore({
        id: membershipId,
        workspaceId: WORKSPACE_ID,
        userId,
        role: Role.create("viewer"),
        invitedBy: null,
        createdAt: T0,
        updatedAt: T0,
        version: 1,
      }),
    );
    transaction.repositories.memberProfiles.addProfile({
      userId,
      email: EmailAddress.create(email),
      displayName: `Member ${String(n)}`,
    });
  }

  /** An invite already in the store; by default it is still open for another day. */
  function addInvite(
    n: number,
    email: string,
    expiresAt: Date = new Date(NOW.getTime() + DAY_MS),
  ): Invite {
    const invite = Invite.restore({
      id: InviteId.create(uuidFor("0193a5e3", n)),
      workspaceId: WORKSPACE_ID,
      email: EmailAddress.create(email),
      role: InviteRole.create("viewer"),
      tokenHash: TokenHash.create(hashOf(200)),
      createdBy: CALLER_ID,
      createdAt: T0,
      expiresAt,
      acceptedAt: null,
      acceptedBy: null,
    });
    store.invites.set(invite.id.value, invite);
    return invite;
  }

  /** Puts rows in the fake outbox as if invite emails were queued at `queuedAt`. */
  function seedQueued(
    count: number,
    queuedAt: Date,
    workspaceId: WorkspaceId = WORKSPACE_ID,
  ): void {
    for (let i = 0; i < count; i += 1) {
      transaction.repositories.inviteEmails.seedQueued(
        {
          workspaceId,
          toEmail: EmailAddress.create(`seed${String(i)}@example.com`),
          inviteUrl: "https://app.vetoflux.test/invite#token=seed",
          workspaceName: WORKSPACE_NAME,
          inviterName: INVITER_NAME,
          role: "viewer",
          expiresAt: new Date(queuedAt.getTime() + 7 * DAY_MS),
        },
        queuedAt,
      );
    }
  }

  function failOutboxInsert(): void {
    transaction.repositories.inviteEmails.enqueueInviteEmail = () =>
      Promise.reject(new Error("outbox unavailable"));
  }

  function input(overrides: Partial<CreateInviteInput> = {}): CreateInviteInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: CALLER_ID,
      email: EMAIL,
      role: "viewer",
      ip: IP,
      ...overrides,
    };
  }

  async function failureOf(request: CreateInviteInput): Promise<DomainError> {
    try {
      await createInvite.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected CreateInvite to fail");
  }

  return {
    store,
    transaction,
    tokens,
    ids,
    createInvite,
    addWorkspace,
    addMember,
    addInvite,
    seedQueued,
    failOutboxInsert,
    input,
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

describe("CreateInvite", () => {
  it.each([
    ["role owner", { role: "owner" }],
    ["an unknown role", { role: "superuser" }],
    ["an empty role", { role: "" }],
    ["a malformed email", { email: "not-an-email" }],
    ["an empty email", { email: "" }],
  ])("rejects %s before any write", async (_label, overrides) => {
    const { store, transaction, tokens, ids, addWorkspace, input, failureOf } = setup();
    addWorkspace();
    const before = store.snapshot();

    const error = await failureOf(input(overrides));

    expect(error.code).toBe("VF_VALIDATION_FAILED");
    expect(transaction.workspacesSeen).toEqual([]);
    expect(store.snapshot()).toEqual(before);
    expect(tokens.issued).toEqual([]);
    expect(ids.issued).toEqual([]);
  });

  it("fails with VF_UNAUTHENTICATED when the inviter's profile is gone, and writes nothing", async () => {
    const { store, transaction, tokens, ids, addWorkspace, input, failureOf } = setup();
    addWorkspace();
    const before = store.snapshot();

    const error = await failureOf(input({ userId: UserId.create(uuidFor("0193a5e2", 404)) }));

    expect(error.code).toBe("VF_UNAUTHENTICATED");
    expect(transaction.workspacesSeen).toEqual([]);
    expect(store.snapshot()).toEqual(before);
    expect(tokens.issued).toEqual([]);
    expect(ids.issued).toEqual([]);
  });

  it("fails with VF_NOT_FOUND when the workspace is missing", async () => {
    const { store, input, failureOf } = setup();

    const error = await failureOf(input());

    expect(error.code).toBe("VF_NOT_FOUND");
    expect(store.isEmpty()).toBe(true);
  });

  it("fails with VF_CONFLICT when an unexpired open invite exists", async () => {
    const { store, tokens, addWorkspace, addInvite, input, failureOf } = setup();
    addWorkspace();
    addInvite(1, EMAIL);
    const before = store.snapshot();

    const error = await failureOf(input());

    expect(error.code).toBe("VF_CONFLICT");
    expect(store.snapshot()).toEqual(before);
    expect(store.inviteEmails).toEqual([]);
    expect(tokens.issued).toEqual([]);
  });

  it("fails with VF_CONFLICT when the email is already a member, ignoring case", async () => {
    const { store, addWorkspace, addMember, input, failureOf } = setup();
    addWorkspace();
    addMember(1, "new.person@example.com");
    const before = store.snapshot();

    const error = await failureOf(input({ email: "New.Person@EXAMPLE.com" }));

    expect(error.code).toBe("VF_CONFLICT");
    expect(store.snapshot()).toEqual(before);
    expect(store.inviteEmails).toEqual([]);
  });

  it("fails with VF_RATE_LIMITED past the per-workspace limit", async () => {
    const { store, addWorkspace, seedQueued, input, failureOf } = setup();
    addWorkspace();
    seedQueued(SETTINGS.inviteLimitPerHour, new Date(NOW.getTime() - 10 * 60 * 1000));
    const before = store.snapshot();

    const error = await failureOf(input());

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(store.snapshot()).toEqual(before);
    expect(store.invites.size).toBe(0);
  });

  it("allows an invite just under the limit", async () => {
    const { store, createInvite, addWorkspace, seedQueued, input } = setup();
    addWorkspace();
    seedQueued(SETTINGS.inviteLimitPerHour - 1, new Date(NOW.getTime() - 10 * 60 * 1000));

    await createInvite.execute(input());

    expect(store.invites.size).toBe(1);
  });

  it("does not count rows older than an hour or rows of another workspace", async () => {
    const { store, createInvite, addWorkspace, seedQueued, input } = setup();
    addWorkspace();
    seedQueued(SETTINGS.inviteLimitPerHour, new Date(NOW.getTime() - HOUR_MS - 1000));
    seedQueued(
      SETTINGS.inviteLimitPerHour,
      new Date(NOW.getTime() - 60 * 1000),
      OTHER_WORKSPACE_ID,
    );

    await createInvite.execute(input());

    expect(store.invites.size).toBe(1);
  });

  it("counts invites that were cancelled", async () => {
    const { store, createInvite, addWorkspace, input, failureOf } = setup();
    addWorkspace();
    for (let i = 0; i < SETTINGS.inviteLimitPerHour; i += 1) {
      await createInvite.execute(input({ email: `person${String(i)}@example.com` }));
    }
    // Cancelling deletes the invite row, but the outbox row stays.
    store.invites.clear();

    const error = await failureOf(input({ email: "one.more@example.com" }));

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(store.invites.size).toBe(0);
    expect(store.inviteEmails).toHaveLength(SETTINGS.inviteLimitPerHour);
  });

  it("replaces an expired open invite", async () => {
    const { store, createInvite, addWorkspace, addInvite, input } = setup();
    addWorkspace();
    const old = addInvite(1, EMAIL, new Date(NOW.getTime() - 1000));

    const result = await createInvite.execute(input());

    expect(store.invites.has(old.id.value)).toBe(false);
    expect(store.invites.size).toBe(1);
    expect(store.invites.has(result.id)).toBe(true);
    expect(store.inviteEmails).toHaveLength(1);
  });

  it("writes nothing when the outbox insert fails", async () => {
    const { store, createInvite, addWorkspace, failOutboxInsert, input } = setup();
    addWorkspace();
    const before = store.snapshot();
    failOutboxInsert();

    await expect(createInvite.execute(input())).rejects.toThrow("outbox unavailable");

    expect(store.snapshot()).toEqual(before);
    expect(store.invites.size).toBe(0);
    expect(store.configChanges).toEqual([]);
  });

  it("stores only the token hash, queues the link with the token in the fragment, and returns no token", async () => {
    const { store, tokens, createInvite, addWorkspace, input } = setup();
    addWorkspace();

    const result = await createInvite.execute(input({ role: "approver" }));

    const token = tokens.issued[0];
    expect(token?.value).toBe("opaque-token-1");
    const stored = [...store.invites.values()];
    expect(stored).toHaveLength(1);
    expect(token?.hash.toBytes()).toEqual(hashOf(1));
    expect(stored[0]?.tokenHash.toBytes()).toEqual(token?.hash.toBytes());
    expect(store.inviteEmails).toHaveLength(1);
    const queued = store.inviteEmails[0]?.email;
    expect(queued?.inviteUrl).toBe("https://app.vetoflux.test/invite#token=opaque-token-1");
    expect(queued?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(queued?.toEmail.equals(EmailAddress.create(EMAIL))).toBe(true);
    expect(queued?.workspaceName).toBe(WORKSPACE_NAME);
    expect(queued?.inviterName).toBe(INVITER_NAME);
    expect(queued?.role).toBe("approver");
    expect(queued?.expiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY_MS));
    const json = JSON.stringify(result);
    expect(json).not.toContain("opaque-token-1");
    expect(json).not.toContain("#token");
  });

  it("returns the invite's wire fields", async () => {
    const { createInvite, addWorkspace, input } = setup();
    addWorkspace();

    const result = await createInvite.execute(input({ role: "admin" }));

    expect(result).toEqual({
      id: "0193a5e0-0000-7000-8000-000000000001",
      email: EMAIL,
      role: "admin",
      expiresAt: new Date(NOW.getTime() + 7 * DAY_MS).toISOString(),
      createdAt: NOW.toISOString(),
      createdBy: CALLER_ID.value,
    });
  });

  it("records membership.invited; the event contains neither the email nor the token, and the result contains no token", async () => {
    const { store, createInvite, addWorkspace, input } = setup();
    addWorkspace();

    const result = await createInvite.execute(input());

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.invited");
    expect(change?.entityType).toBe("invite");
    expect(change?.entityId).toBe(result.id);
    expect(change?.changedFields).toEqual(["email", "role"]);
    expect(change?.actorUserId?.equals(CALLER_ID)).toBe(true);
    expect(change?.actorIp).toBe(IP);
    expect(change?.occurredAt).toEqual(NOW);
    const eventJson = JSON.stringify(change);
    expect(eventJson).not.toContain(EMAIL);
    expect(eventJson).not.toContain("@");
    expect(eventJson).not.toContain("opaque-token-1");
    expect(JSON.stringify(result)).not.toContain("opaque-token-1");
  });

  it("runs inside asWorkspace with the given workspace and user", async () => {
    const { transaction, createInvite, addWorkspace, input } = setup();
    addWorkspace();

    await createInvite.execute(input());

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(transaction.workspacesSeen[0]?.userId.equals(CALLER_ID)).toBe(true);
  });

  describe("with an Idempotency-Key", () => {
    it("claims the key in the workspace scope and stores the result", async () => {
      const { store, createInvite, addWorkspace, input } = setup();
      addWorkspace();

      const result = await createInvite.execute(
        input({ idempotency: { key: KEY, requestHash: hashOf(1) } }),
      );

      const stored = [...store.idempotencyKeys.values()];
      expect(stored).toHaveLength(1);
      expect(stored[0]?.scope).toBe(scopeFor(WORKSPACE_ID));
      expect(stored[0]?.key).toBe(KEY);
      expect(stored[0]?.userId).toBe(CALLER_ID.value);
      expect(stored[0]?.resultJson).toBe(JSON.stringify(result));
    });

    it("returns the first invite for a repeated key and queues no second email", async () => {
      const { store, tokens, createInvite, addWorkspace, input } = setup();
      addWorkspace();
      const request = input({ idempotency: { key: KEY, requestHash: hashOf(1) } });
      const first = await createInvite.execute(request);
      const before = store.snapshot();

      const second = await createInvite.execute(request);

      expect(second).toEqual(first);
      expect(store.snapshot()).toEqual(before);
      expect(store.inviteEmails).toHaveLength(1);
      expect(tokens.issued).toHaveLength(1);
    });

    it("fails with VF_CONFLICT for a different body with the same key and writes nothing", async () => {
      const { store, createInvite, addWorkspace, input, failureOf } = setup();
      addWorkspace();
      await createInvite.execute(input({ idempotency: { key: KEY, requestHash: hashOf(1) } }));
      const before = store.snapshot();

      const error = await failureOf(
        input({
          email: "other@example.com",
          idempotency: { key: KEY, requestHash: hashOf(2) },
        }),
      );

      expect(error.code).toBe("VF_CONFLICT");
      expect(store.snapshot()).toEqual(before);
    });

    it("leaves no key behind when the request fails", async () => {
      const { store, createInvite, addWorkspace, failOutboxInsert, input } = setup();
      addWorkspace();
      const before = store.snapshot();
      failOutboxInsert();

      await expect(
        createInvite.execute(input({ idempotency: { key: KEY, requestHash: hashOf(1) } })),
      ).rejects.toThrow("outbox unavailable");

      expect(store.idempotencyKeys.size).toBe(0);
      expect(store.snapshot()).toEqual(before);
    });

    it("treats the same key in another workspace as a different key", async () => {
      const { store, createInvite, addWorkspace, input } = setup();
      addWorkspace();
      addWorkspace(OTHER_WORKSPACE_ID);
      const idempotency = { key: KEY, requestHash: hashOf(1) };
      const first = await createInvite.execute(input({ idempotency }));

      const second = await createInvite.execute(
        input({ workspaceId: OTHER_WORKSPACE_ID, idempotency }),
      );

      expect(second.id).not.toBe(first.id);
      expect(store.invites.size).toBe(2);
      expect(store.idempotencyKeys.size).toBe(2);
      const scopes = [...store.idempotencyKeys.values()].map((row) => row.scope).sort();
      expect(scopes).toEqual([scopeFor(WORKSPACE_ID), scopeFor(OTHER_WORKSPACE_ID)].sort());
    });

    it("fails closed with VF_INTERNAL when a replayed result has the wrong shape", async () => {
      const { store, transaction, addWorkspace, input, failureOf } = setup();
      addWorkspace();
      transaction.repositories.idempotencyKeys.seedCompleted(
        { userId: CALLER_ID, scope: scopeFor(WORKSPACE_ID), key: KEY, requestHash: hashOf(1) },
        { id: 42 },
      );
      const before = store.snapshot();

      const error = await failureOf(input({ idempotency: { key: KEY, requestHash: hashOf(1) } }));

      expect(error.code).toBe("VF_INTERNAL");
      expect(store.snapshot()).toEqual(before);
      expect(store.inviteEmails).toEqual([]);
    });
  });
});
