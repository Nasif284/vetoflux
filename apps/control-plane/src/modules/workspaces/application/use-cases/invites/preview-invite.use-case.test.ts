import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { FakeAccountDirectory } from "../../../../../../test/fakes/workspaces/services/fake-account-directory.ts";
import { FakeRateLimiter } from "../../../../../../test/fakes/workspaces/services/fake-rate-limiter.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Membership } from "../../../domain/entities/membership.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { MembershipId } from "../../../domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { PreviewInviteUseCase } from "./preview-invite.use-case.ts";
import type { IPreviewInviteInput } from "../../ports/use-cases/invites/preview-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const EXPIRES_AT = new Date("2026-12-15T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
const INVITED_EMAIL = "invitee@example.com";
const IP = "203.0.113.7";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const LIMIT = 30;
const WINDOW_SECONDS = 600;

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const inviters = transaction.repositories.inviters;
  const accounts = new FakeAccountDirectory();
  const tokens = new FakeOpaqueTokenFactory();
  const rateLimiter = new FakeRateLimiter();
  const previewInvite = new PreviewInviteUseCase({
    transaction,
    accounts,
    tokens,
    rateLimiter,
    clock,
    settings: { previewPerIp: { limit: LIMIT, windowSeconds: WINDOW_SECONDS } },
  });

  function addProfile(displayName = "Inviter Name"): void {
    inviters.addName(INVITER_ID, displayName);
    const membership = Membership.restore({
      id: MembershipId.create("0193a5e3-7b1c-7d2e-8f3a-00000000aaaa"),
      workspaceId: WORKSPACE_ID,
      userId: INVITER_ID,
      role: Role.create("owner"),
      invitedBy: null,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    store.memberships.set(membership.id.value, membership);
  }

  function removeInviterFromWorkspace(): void {
    store.memberships.clear();
  }

  function addWorkspace(
    status: "active" | "suspended" | "archived" = "active",
    name = "Acme",
  ): void {
    const created = Workspace.create({
      id: WORKSPACE_ID,
      slug: WorkspaceSlug.create("acme"),
      name: WorkspaceName.create(name),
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
      acceptedAt?: Date | null;
      store?: boolean;
      id?: string;
    } = {},
  ): { invite: Invite; token: string } {
    const issued = tokens.create();
    const acceptedAt = options.acceptedAt ?? null;
    const invite = Invite.restore({
      id: InviteId.create(options.id ?? INVITE_UUID),
      workspaceId: WORKSPACE_ID,
      email: EmailAddress.create(INVITED_EMAIL),
      role: InviteRole.create(options.role ?? "viewer"),
      tokenHash: issued.hash,
      createdBy: INVITER_ID,
      createdAt: T0,
      expiresAt: options.expiresAt ?? EXPIRES_AT,
      acceptedAt,
      acceptedBy: acceptedAt === null ? null : OTHER_USER_ID,
    });
    if (options.store !== false) {
      store.invites.set(invite.id.value, invite);
    }
    return { invite, token: issued.value };
  }

  function arrange(options: Parameters<typeof addInvite>[0] = {}) {
    addWorkspace();
    addProfile();
    return addInvite(options);
  }

  function requestFor(token: string, overrides: Partial<IPreviewInviteInput> = {}) {
    return { token, ip: IP, ...overrides };
  }

  async function failureOf(request: IPreviewInviteInput): Promise<DomainError> {
    try {
      await previewInvite.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected PreviewInvite to fail");
  }

  return {
    store,
    transaction,
    inviters,
    accounts,
    tokens,
    rateLimiter,
    previewInvite,
    removeInviterFromWorkspace,
    addProfile,
    addWorkspace,
    addInvite,
    arrange,
    requestFor,
    failureOf,
  };
}

describe("PreviewInvite", () => {
  it("fails with VF_RATE_LIMITED past the per-IP limit and reads no invite", async () => {
    const { store, transaction, inviters, accounts, rateLimiter, arrange, requestFor, failureOf } =
      setup();
    const { token } = arrange();
    rateLimiter.refuse(RateLimitScopes.INVITE_PREVIEW_BY_IP);
    inviters.failWith(new Error("the inviter must not be looked up"));
    accounts.failWith(new Error("accounts must not be asked"));
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(rateLimiter.hits).toEqual([
      {
        scope: RateLimitScopes.INVITE_PREVIEW_BY_IP,
        subject: IP,
        limit: LIMIT,
        windowSeconds: WINDOW_SECONDS,
      },
    ]);
    expect(transaction.inviteTokenHoldersSeen).toEqual([]);
    expect(transaction.usersSeen).toEqual([]);
    expect(transaction.inviteTokensSeen).toEqual([]);
    expect(transaction.workspacesSeen).toEqual([]);
    expect(accounts.asked).toEqual([]);
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_RATE_LIMITED on the request after the limit is used up", async () => {
    const { transaction, previewInvite, rateLimiter, arrange, requestFor, failureOf } = setup();
    const { token } = arrange();
    for (let i = 0; i < LIMIT; i += 1) {
      await previewInvite.execute(requestFor(token));
    }
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(LIMIT);

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_RATE_LIMITED");
    expect(rateLimiter.countOf(RateLimitScopes.INVITE_PREVIEW_BY_IP, IP)).toBe(LIMIT + 1);
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(LIMIT);
  });

  it("counts an IPv6 address by its /64", async () => {
    const { previewInvite, rateLimiter, arrange, requestFor } = setup();
    const { token } = arrange();

    await previewInvite.execute(requestFor(token, { ip: "2001:DB8:1:2:aaaa:bbbb:cccc:dddd" }));
    await previewInvite.execute(requestFor(token, { ip: "2001:db8:1:2::1" }));

    expect(rateLimiter.hits.map((hit) => hit.subject)).toEqual([
      "2001:db8:1:2::/64",
      "2001:db8:1:2::/64",
    ]);
    expect(
      rateLimiter.hits.every((hit) => hit.scope === RateLimitScopes.INVITE_PREVIEW_BY_IP),
    ).toBe(true);
  });

  it("counts a missing client address in one shared bucket", async () => {
    const { previewInvite, rateLimiter, arrange, requestFor } = setup();
    const { token } = arrange();

    await previewInvite.execute(requestFor(token, { ip: null }));

    expect(rateLimiter.hits).toHaveLength(1);
    expect(rateLimiter.hits[0]?.subject).toBe("unknown");
  });

  it("fails with VF_TOKEN_INVALID for an empty, over-long, unknown, used or cancelled token, with one message", async () => {
    const { transaction, arrange, addInvite, requestFor, failureOf } = setup();
    const { token: usableToken } = arrange();
    const { token: usedToken } = addInvite({
      id: "0193a5e3-7b1c-7d2e-8f3a-000000000002",
      acceptedAt: new Date("2026-12-08T12:00:00Z"),
    });
    const { token: cancelledToken } = addInvite({ store: false });
    expect(usableToken).not.toBe(usedToken);

    const empty = await failureOf(requestFor(""));
    const overLong = await failureOf(requestFor("a".repeat(44)));
    expect(transaction.inviteTokenHoldersSeen).toEqual([]);

    const unknown = await failureOf(requestFor("never-issued-token"));
    const used = await failureOf(requestFor(usedToken));
    const cancelled = await failureOf(requestFor(cancelledToken));

    const errors = [empty, overLong, unknown, used, cancelled];
    for (const error of errors) {
      expect(error.code).toBe("VF_TOKEN_INVALID");
      expect(error.message).toBe(empty.message);
    }
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(3);
  });

  it("accepts a token of exactly 43 characters as long enough to look up", async () => {
    const { transaction, arrange, requestFor, failureOf } = setup();
    arrange();

    const error = await failureOf(requestFor("a".repeat(43)));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(1);
  });

  it.each(["suspended", "archived"] as const)(
    "fails with VF_TOKEN_INVALID when the workspace is %s",
    async (status) => {
      const { addWorkspace, addProfile, addInvite, accounts, requestFor, failureOf } = setup();
      addWorkspace(status);
      addProfile();
      const { token } = addInvite();
      const unknown = await failureOf(requestFor("never-issued-token"));

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_TOKEN_INVALID");
      expect(error.message).toBe(unknown.message);
      expect(accounts.asked).toEqual([]);
    },
  );

  it("fails with VF_TOKEN_INVALID when the workspace no longer exists", async () => {
    const { addProfile, addInvite, accounts, requestFor, failureOf } = setup();
    addProfile();
    const { token } = addInvite();
    const unknown = await failureOf(requestFor("never-issued-token"));

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(error.message).toBe(unknown.message);
    expect(accounts.asked).toEqual([]);
  });

  it.each([
    ["long ago", new Date("2026-12-08T08:30:00Z")],
    ["exactly at expires_at", NOW],
  ])(
    "fails with VF_INVITE_EXPIRED for an expired invite and returns no names (%s)",
    async (_label, expiresAt) => {
      const { inviters, accounts, arrange, requestFor, failureOf } = setup();
      const { token } = arrange({ expiresAt });
      inviters.failWith(new Error("the inviter must not be looked up"));
      accounts.failWith(new Error("accounts must not be asked"));

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_INVITE_EXPIRED");
      expect(accounts.asked).toEqual([]);
      expect(JSON.stringify(error)).not.toContain("Acme");
      expect(JSON.stringify(error)).not.toContain("Inviter Name");
    },
  );

  it("writes nothing in any case", async () => {
    const { store, previewInvite, rateLimiter, arrange, addInvite, requestFor, failureOf } =
      setup();
    const { token } = arrange();
    const { token: usedToken } = addInvite({
      id: "0193a5e3-7b1c-7d2e-8f3a-000000000002",
      acceptedAt: new Date("2026-12-08T12:00:00Z"),
    });
    const before = store.snapshot();

    await previewInvite.execute(requestFor(token));
    expect(store.snapshot()).toEqual(before);

    await failureOf(requestFor(""));
    await failureOf(requestFor("never-issued-token"));
    await failureOf(requestFor(usedToken));
    expect(store.snapshot()).toEqual(before);

    rateLimiter.refuse(RateLimitScopes.INVITE_PREVIEW_BY_IP);
    await failureOf(requestFor(token));
    expect(store.snapshot()).toEqual(before);
  });

  it("writes nothing for an expired invite or an inactive workspace", async () => {
    const expired = setup();
    const { token: expiredToken } = expired.arrange({ expiresAt: NOW });
    const expiredBefore = expired.store.snapshot();
    await expired.failureOf(expired.requestFor(expiredToken));
    expect(expired.store.snapshot()).toEqual(expiredBefore);

    const suspended = setup();
    suspended.addWorkspace("suspended");
    const { token: suspendedToken } = suspended.addInvite();
    const suspendedBefore = suspended.store.snapshot();
    await suspended.failureOf(suspended.requestFor(suspendedToken));
    expect(suspended.store.snapshot()).toEqual(suspendedBefore);
  });

  it("returns cleaned workspace and inviter names, the invite's email and role, and accountExists", async () => {
    const {
      transaction,
      accounts,
      addWorkspace,
      addProfile,
      addInvite,
      previewInvite,
      requestFor,
    } = setup();
    addWorkspace("active", "Acme\u202EInc");
    addProfile("Alice\u202E\u2066 Smith\nAdmin");
    const { invite, token } = addInvite({ role: "approver" });

    const withoutAccount = await previewInvite.execute(requestFor(token));

    expect(withoutAccount).toEqual({
      workspaceName: "Acme Inc",
      inviterDisplayName: "Alice Smith Admin",
      email: INVITED_EMAIL,
      role: "approver",
      expiresAt: EXPIRES_AT,
      accountExists: false,
    });

    accounts.add(EmailAddress.create("Invitee@Example.com"));

    const withAccount = await previewInvite.execute(requestFor(token));

    expect(withAccount.accountExists).toBe(true);
    expect(accounts.asked.every((asked) => asked.equals(invite.email))).toBe(true);
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(2);
    for (const seen of transaction.inviteTokenHoldersSeen) {
      expect(seen.toBytes()).toEqual(invite.tokenHash.toBytes());
    }
    expect(transaction.usersSeen).toEqual([]);
    expect(transaction.inviteTokensSeen).toEqual([]);
    expect(transaction.workspacesSeen).toEqual([]);
  });

  it("does not put the token or the invite id in its result", async () => {
    const { arrange, previewInvite, requestFor } = setup();
    const { token } = arrange();

    const result = await previewInvite.execute(requestFor(token));

    expect(Object.keys(result).sort()).toEqual([
      "accountExists",
      "email",
      "expiresAt",
      "inviterDisplayName",
      "role",
      "workspaceName",
    ]);
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain(INVITE_UUID);
  });

  it("returns inviterDisplayName null when the inviter's profile is gone", async () => {
    const { addWorkspace, addInvite, previewInvite, requestFor } = setup();
    addWorkspace();
    const { token } = addInvite();

    const result = await previewInvite.execute(requestFor(token));

    expect(result.inviterDisplayName).toBeNull();
    expect(result.workspaceName).toBe("Acme");
    expect(result.email).toBe(INVITED_EMAIL);
  });

  it("returns inviterDisplayName null once the inviter is no longer a member of the workspace", async () => {
    const {
      addWorkspace,
      addProfile,
      addInvite,
      previewInvite,
      requestFor,
      removeInviterFromWorkspace,
    } = setup();
    addWorkspace();
    addProfile("Ivy Inviter");
    const { token } = addInvite();
    removeInviterFromWorkspace();

    const result = await previewInvite.execute(requestFor(token));

    expect(result.inviterDisplayName).toBeNull();
  });

  it("never opens a transaction as the inviter: the name comes from the token holder's view", async () => {
    const { transaction, inviters, arrange, previewInvite, requestFor } = setup();
    const { token } = arrange();

    const result = await previewInvite.execute(requestFor(token));

    expect(result.inviterDisplayName).toBe("Inviter Name");
    expect(inviters.calls).toBe(1);
    expect(transaction.usersSeen).toEqual([]);
  });

  it("returns inviterDisplayName null when nothing is left of the name after cleaning", async () => {
    const { addWorkspace, addProfile, addInvite, previewInvite, requestFor } = setup();
    addWorkspace();
    addProfile("\u202E\u2066\n");
    const { token } = addInvite();

    const result = await previewInvite.execute(requestFor(token));

    expect(result.inviterDisplayName).toBeNull();
  });
});
