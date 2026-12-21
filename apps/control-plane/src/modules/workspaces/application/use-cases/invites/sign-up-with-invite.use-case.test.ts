import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { FakeOpaqueTokenFactory } from "../../../../../../test/fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { InMemoryWorkspacesStore } from "../../../../../../test/fakes/workspaces/repositories/in-memory-workspaces-store.ts";
import { FakeInvitedAccounts } from "../../../../../../test/fakes/workspaces/services/fake-invited-accounts.ts";
import { FakeRateLimiter } from "../../../../../../test/fakes/workspaces/services/fake-rate-limiter.ts";
import { InMemoryWorkspacesTransaction } from "../../../../../../test/fakes/workspaces/services/in-memory-workspaces-transaction.ts";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import type { TokenHash } from "../../../../../shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { Invite } from "../../../domain/entities/invite.entity.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { RateLimitScopes } from "../../../domain/enums/rate-limit-scope.enum.ts";
import { WorkspacesErrors } from "../../../domain/errors/workspaces.errors.ts";
import { InviteId } from "../../../domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../domain/value-objects/invite-role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { RedeemInviteUseCase } from "./redeem-invite.use-case.ts";
import { SignUpWithInviteUseCase } from "./sign-up-with-invite.use-case.ts";
import type { SignUpWithInviteInput } from "../../ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const NOW = new Date("2026-12-09T08:30:00Z");
const EXPIRES_AT = new Date("2026-12-15T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const INVITER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const OTHER_USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f99");
const NEW_USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f88";
const INVITED_EMAIL = "invitee@example.com";
const IP = "203.0.113.7";
const USER_AGENT = "vitest-agent";
const PASSWORD = "correct horse battery staple";
const DISPLAY_NAME = "New Person";
const INVITE_UUID = "0193a5e3-7b1c-7d2e-8f3a-000000000001";
const IP_LIMIT = { limit: 20, windowSeconds: 3600 };
const TOKEN_LIMIT = { limit: 10, windowSeconds: 3600 };

// Counts how often the token is hashed, and with what.
class CountingTokenFactory extends FakeOpaqueTokenFactory {
  readonly hashed: string[] = [];

  override hashOf(value: string): TokenHash {
    this.hashed.push(value);
    return super.hashOf(value);
  }
}

// Lets a test change the world after the pre-check but before the joined transaction.
class HookedInvitedAccounts extends FakeInvitedAccounts {
  beforeRegister: (() => void) | null = null;

  override register<T>(
    request: Parameters<FakeInvitedAccounts["register"]>[0] & {
      joinWorkspace: (userId: UserId) => Promise<T>;
    },
  ) {
    this.beforeRegister?.();
    return super.register(request);
  }
}

function hexOf(hash: TokenHash): string {
  return Buffer.from(hash.toBytes()).toString("hex");
}

function setup() {
  const store = new InMemoryWorkspacesStore();
  const clock = new FixedClock(NOW);
  const transaction = new InMemoryWorkspacesTransaction(store, clock);
  const tokens = new CountingTokenFactory();
  const ids = new SequentialIdGenerator();
  const rateLimiter = new FakeRateLimiter();
  const accounts = new HookedInvitedAccounts({
    store,
    transaction,
    newUserIds: [NEW_USER_UUID],
  });
  const signUp = new SignUpWithInviteUseCase({
    transaction,
    accounts,
    tokens,
    rateLimiter,
    clock,
    redeemInvite: new RedeemInviteUseCase({ ids }),
    settings: { signUpPerIp: IP_LIMIT, signUpPerToken: TOKEN_LIMIT },
  });

  function workspaceWith(status: "active" | "suspended" | "archived"): Workspace {
    const created = Workspace.create({
      id: WORKSPACE_ID,
      slug: WorkspaceSlug.create("acme"),
      name: WorkspaceName.create("Acme"),
      timeZone: TimeZone.create("UTC"),
      createdBy: INVITER_ID,
      now: T0,
    });
    return Workspace.restore({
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
  }

  function addWorkspace(status: "active" | "suspended" | "archived" = "active"): void {
    store.workspaces.set(WORKSPACE_ID.value, workspaceWith(status));
  }

  function suspendWorkspace(): void {
    store.workspaces.set(WORKSPACE_ID.value, workspaceWith("suspended"));
  }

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
    return addInvite(options);
  }

  function requestFor(
    token: string,
    overrides: Partial<SignUpWithInviteInput> = {},
  ): SignUpWithInviteInput {
    return {
      token,
      password: PASSWORD,
      displayName: DISPLAY_NAME,
      ip: IP,
      userAgent: USER_AGENT,
      ...overrides,
    };
  }

  async function failureOf(request: SignUpWithInviteInput): Promise<DomainError> {
    try {
      await signUp.execute(request);
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return error as DomainError;
    }
    throw new Error("expected SignUpWithInvite to fail");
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
    tokens,
    ids,
    rateLimiter,
    accounts,
    signUp,
    addWorkspace,
    suspendWorkspace,
    addInvite,
    arrange,
    requestFor,
    failureOf,
    storedInvite,
  };
}

describe("SignUpWithInvite", () => {
  it("fails with VF_RATE_LIMITED past the per-IP limit, then past the per-token limit, before any invite read", async () => {
    // Phase 1: the per-IP bucket refuses first, so nothing else is touched.
    const byIp = setup();
    const { token } = byIp.arrange();
    byIp.rateLimiter.refuse(RateLimitScopes.INVITE_SIGN_UP_BY_IP);
    const beforeIp = byIp.store.snapshot();

    const ipError = await byIp.failureOf(byIp.requestFor(token));

    expect(ipError.code).toBe("VF_RATE_LIMITED");
    expect(byIp.rateLimiter.hits).toEqual([
      { scope: RateLimitScopes.INVITE_SIGN_UP_BY_IP, subject: IP, ...IP_LIMIT },
    ]);
    expect(byIp.tokens.hashed).toEqual([]);
    expect(byIp.transaction.inviteTokenHoldersSeen).toEqual([]);
    expect(byIp.transaction.inviteSignUpsSeen).toEqual([]);
    expect(byIp.accounts.calls).toBe(0);
    expect(byIp.accounts.accounts).toEqual([]);
    expect(byIp.store.snapshot()).toEqual(beforeIp);

    // Phase 2: the IP bucket allows, the per-token bucket refuses.
    const byToken = setup();
    const issued = byToken.arrange();
    byToken.rateLimiter.refuse(RateLimitScopes.INVITE_SIGN_UP_BY_TOKEN);
    const beforeToken = byToken.store.snapshot();

    const tokenError = await byToken.failureOf(byToken.requestFor(issued.token));

    expect(tokenError.code).toBe("VF_RATE_LIMITED");
    expect(tokenError.message).toBe(ipError.message);
    expect(byToken.rateLimiter.hits).toEqual([
      { scope: RateLimitScopes.INVITE_SIGN_UP_BY_IP, subject: IP, ...IP_LIMIT },
      {
        scope: RateLimitScopes.INVITE_SIGN_UP_BY_TOKEN,
        subject: hexOf(issued.invite.tokenHash),
        ...TOKEN_LIMIT,
      },
    ]);
    expect(byToken.transaction.inviteTokenHoldersSeen).toEqual([]);
    expect(byToken.transaction.inviteSignUpsSeen).toEqual([]);
    expect(byToken.accounts.calls).toBe(0);
    expect(byToken.accounts.accounts).toEqual([]);
    expect(byToken.store.snapshot()).toEqual(beforeToken);
  });

  it("fails closed with VF_DEPENDENCY_UNAVAILABLE when the rate limiter is down, and creates nothing", async () => {
    const { store, transaction, tokens, accounts, rateLimiter, arrange, failureOf, requestFor } =
      setup();
    const { token } = arrange();
    rateLimiter.failWith(WorkspacesErrors.rateLimiterUnavailable(new Error("database down")));
    const before = store.snapshot();

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_DEPENDENCY_UNAVAILABLE");
    expect(tokens.hashed).toEqual([]);
    expect(transaction.inviteTokenHoldersSeen).toEqual([]);
    expect(transaction.inviteSignUpsSeen).toEqual([]);
    expect(accounts.calls).toBe(0);
    expect(accounts.accounts).toEqual([]);
    expect(store.snapshot()).toEqual(before);
  });

  it("fails with VF_TOKEN_INVALID for an unknown, used or cancelled token and never registers an account", async () => {
    const {
      store,
      transaction,
      tokens,
      rateLimiter,
      accounts,
      arrange,
      addInvite,
      requestFor,
      failureOf,
    } = setup();
    arrange();
    const used = addInvite({ acceptedAt: new Date("2026-12-08T12:00:00Z") });
    const cancelled = addInvite({ store: false });
    const before = store.snapshot();

    const empty = await failureOf(requestFor(""));
    const overLong = await failureOf(requestFor("a".repeat(44)));
    // Security: a bad-length token is refused before it is hashed or counted.
    expect(tokens.hashed).toEqual([]);
    expect(transaction.inviteTokenHoldersSeen).toEqual([]);
    expect(
      rateLimiter.hits.every((hit) => hit.scope === RateLimitScopes.INVITE_SIGN_UP_BY_IP),
    ).toBe(true);

    const unknown = await failureOf(requestFor("never-issued-token"));
    const usedError = await failureOf(requestFor(used.token));
    const cancelledError = await failureOf(requestFor(cancelled.token));

    for (const error of [empty, overLong, unknown, usedError, cancelledError]) {
      expect(error.code).toBe("VF_TOKEN_INVALID");
      // One message for every reason, so the response tells nothing.
      expect(error.message).toBe(empty.message);
    }
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(3);
    expect(transaction.inviteSignUpsSeen).toEqual([]);
    expect(accounts.calls).toBe(0);
    expect(accounts.accounts).toEqual([]);
    expect(store.snapshot()).toEqual(before);
  });

  it.each([
    ["long ago", new Date("2026-12-08T08:30:00Z")],
    ["exactly at expires_at", NOW],
  ])(
    "fails with VF_INVITE_EXPIRED and never registers an account (%s)",
    async (_label, expiresAt) => {
      const { store, transaction, accounts, arrange, requestFor, failureOf, storedInvite } =
        setup();
      const { token } = arrange({ expiresAt });
      const before = store.snapshot();

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_INVITE_EXPIRED");
      expect(accounts.calls).toBe(0);
      expect(accounts.accounts).toEqual([]);
      expect(transaction.inviteSignUpsSeen).toEqual([]);
      expect(store.memberships.size).toBe(0);
      expect(storedInvite().isAccepted()).toBe(false);
      expect(store.snapshot()).toEqual(before);
    },
  );

  it("fails with VF_TOKEN_INVALID when the workspace became inactive, and leaves no account", async () => {
    const {
      store,
      transaction,
      accounts,
      arrange,
      suspendWorkspace,
      requestFor,
      failureOf,
      storedInvite,
    } = setup();
    const { token } = arrange();
    const unknown = await failureOf(requestFor("never-issued-token"));
    // Active at the pre-check, suspended just before the joined transaction runs.
    accounts.beforeRegister = suspendWorkspace;

    const error = await failureOf(requestFor(token));

    expect(error.code).toBe("VF_TOKEN_INVALID");
    expect(error.message).toBe(unknown.message);
    expect(accounts.calls).toBe(1);
    expect(transaction.inviteSignUpsSeen).toHaveLength(1);
    expect(accounts.accounts).toEqual([]);
    expect(store.memberships.size).toBe(0);
    expect(store.configChanges).toEqual([]);
    expect(storedInvite().isAccepted()).toBe(false);
  });

  it("fails with VF_TOKEN_INVALID before registering when the workspace is already inactive or gone", async () => {
    for (const status of ["suspended", "archived", "missing"] as const) {
      const { store, accounts, addWorkspace, addInvite, requestFor, failureOf } = setup();
      if (status !== "missing") {
        addWorkspace(status);
      }
      const { token } = addInvite();
      const before = store.snapshot();

      const error = await failureOf(requestFor(token));

      expect(error.code).toBe("VF_TOKEN_INVALID");
      expect(accounts.calls).toBe(0);
      expect(store.snapshot()).toEqual(before);
    }
  });

  it("when the account registration fails (409), leaves the invite open", async () => {
    const { store, transaction, accounts, arrange, requestFor, storedInvite, signUp } = setup();
    const { token } = arrange();
    const conflict = WorkspacesErrors.openInviteExists();
    accounts.failBeforeJoin(conflict);
    const before = store.snapshot();

    // The error passes through unchanged, so the caller sees the 409.
    await expect(signUp.execute(requestFor(token))).rejects.toBe(conflict);

    expect(conflict.code).toBe("VF_CONFLICT");
    expect(accounts.accounts).toEqual([]);
    expect(transaction.inviteSignUpsSeen).toEqual([]);
    expect(store.memberships.size).toBe(0);
    expect(storedInvite().isAccepted()).toBe(false);
    expect(store.snapshot()).toEqual(before);
  });

  it("when redeeming fails after the account was added, leaves no account, no session and no membership", async () => {
    // Case A: the membership event cannot be written inside the joined transaction.
    const failedWrite = setup();
    const issuedA = failedWrite.arrange();
    const outage = new Error("config change outbox is down");
    failedWrite.transaction.repositories.configChanges.failWith(outage);
    const beforeA = failedWrite.store.snapshot();

    await expect(failedWrite.signUp.execute(failedWrite.requestFor(issuedA.token))).rejects.toBe(
      outage,
    );

    expect(failedWrite.transaction.inviteSignUpsSeen).toHaveLength(1);
    expect(failedWrite.accounts.accounts).toEqual([]);
    expect(failedWrite.store.memberships.size).toBe(0);
    expect(failedWrite.store.configChanges).toEqual([]);
    expect(failedWrite.storedInvite().isAccepted()).toBe(false);
    expect(failedWrite.store.snapshot()).toEqual(beforeA);

    // Case B: everything in the join worked, then the account side fails (session not created).
    const failedLater = setup();
    const issuedB = failedLater.arrange();
    const sessionDown = new Error("session store is down");
    failedLater.accounts.failAfterJoin(sessionDown);
    const beforeB = failedLater.store.snapshot();

    await expect(failedLater.signUp.execute(failedLater.requestFor(issuedB.token))).rejects.toBe(
      sessionDown,
    );

    expect(failedLater.transaction.inviteSignUpsSeen).toHaveLength(1);
    expect(failedLater.accounts.accounts).toEqual([]);
    expect(failedLater.store.memberships.size).toBe(0);
    expect(failedLater.store.configChanges).toEqual([]);
    expect(failedLater.storedInvite().isAccepted()).toBe(false);
    expect(failedLater.store.snapshot()).toEqual(beforeB);
  });

  it("registers the account with the invite's email, never an email from input", async () => {
    const { accounts, arrange, requestFor, signUp } = setup();
    const { invite, token } = arrange({ email: "invitee@example.com" });
    // A client that sends an extra email field must not be able to choose the account's address.
    const withExtraEmail = {
      ...requestFor(token),
      email: "attacker@example.com",
    };

    await signUp.execute(withExtraEmail);

    expect(accounts.accounts).toHaveLength(1);
    const account = accounts.accounts[0];
    expect(account?.email.equals(invite.email)).toBe(true);
    expect(account?.email.value).toBe(INVITED_EMAIL);
    expect(account?.displayName).toBe(DISPLAY_NAME);
    expect(account?.password).toBe(PASSWORD);
    expect(JSON.stringify(accounts.accounts)).not.toContain("attacker@example.com");
  });

  it("creates the membership with the invite's role and invited_by and records membership.added", async () => {
    const { store, transaction, ids, accounts, arrange, requestFor, signUp, storedInvite } =
      setup();
    const { invite, token } = arrange({ role: "approver" });

    const result = await signUp.execute(requestFor(token));

    expect(result.workspaceId).toBe(WORKSPACE_ID.value);
    expect(result.role).toBe("approver");
    expect(result.user).toEqual({
      userId: NEW_USER_UUID,
      email: INVITED_EMAIL,
      displayName: DISPLAY_NAME,
      emailVerifiedAt: NOW,
    });
    expect(result.session.accessToken.token).toBe(`access-${NEW_USER_UUID}`);
    expect(result.session.refreshToken.value).toBe(`refresh-${NEW_USER_UUID}`);
    expect(accounts.accounts).toHaveLength(1);

    expect(store.memberships.size).toBe(1);
    const membership = [...store.memberships.values()][0];
    expect(membership?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(membership?.userId.value).toBe(NEW_USER_UUID);
    expect(membership?.role.value).toBe("approver");
    expect(membership?.invitedBy?.equals(INVITER_ID)).toBe(true);
    expect(membership?.createdAt).toEqual(NOW);

    const accepted = storedInvite();
    expect(accepted.isAccepted()).toBe(true);
    expect(accepted.acceptedAt).toEqual(NOW);
    expect(accepted.acceptedBy?.value).toBe(NEW_USER_UUID);

    expect(store.configChanges).toHaveLength(1);
    const change = store.configChanges[0];
    expect(change?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(change?.eventType).toBe("membership.added");
    expect(change?.entityType).toBe("membership");
    expect(change?.entityId).toBe(ids.issued[0]);
    expect(change?.actorUserId?.value).toBe(NEW_USER_UUID);
    expect(change?.actorIp).toBe(IP);
    expect(change?.changedFields).toEqual(["role"]);
    expect(JSON.stringify(change)).not.toContain(INVITED_EMAIL);
    expect(JSON.stringify(change)).not.toContain(token);

    // The work ran in the joined transaction, for the new user and the invite's hash.
    expect(transaction.inviteSignUpsSeen).toHaveLength(1);
    const [seenUser, seenHash] = transaction.inviteSignUpsSeen[0] ?? [];
    expect(seenUser?.value).toBe(NEW_USER_UUID);
    expect(seenHash?.toBytes()).toEqual(invite.tokenHash.toBytes());
  });

  it("hashes the token only once and looks it up by hash", async () => {
    const { store, transaction, tokens, rateLimiter, arrange, requestFor, signUp } = setup();
    const { invite, token } = arrange();

    await signUp.execute(requestFor(token));

    expect(tokens.hashed).toEqual([token]);
    const expected = invite.tokenHash.toBytes();
    expect(transaction.inviteTokenHoldersSeen).toHaveLength(1);
    expect(transaction.inviteSignUpsSeen).toHaveLength(1);
    const hashesSeen = [
      ...transaction.inviteTokenHoldersSeen,
      ...transaction.inviteSignUpsSeen.map(([, hash]) => hash),
    ];
    for (const hash of hashesSeen) {
      expect(hash.toBytes()).toEqual(expected);
    }
    // The per-token bucket is keyed by the hash, never by the raw token.
    const tokenHit = rateLimiter.hits.find(
      (hit) => hit.scope === RateLimitScopes.INVITE_SIGN_UP_BY_TOKEN,
    );
    expect(tokenHit?.subject).toBe(hexOf(invite.tokenHash));
    expect(JSON.stringify(rateLimiter.hits)).not.toContain(token);
    expect(JSON.stringify([...store.configChanges])).not.toContain(token);
  });
});
