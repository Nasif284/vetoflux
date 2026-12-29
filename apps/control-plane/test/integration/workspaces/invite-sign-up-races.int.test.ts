import { ErrorCodes, isDomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { FakeAccessTokens } from "../../fakes/identity/services/fake-access-tokens.ts";
import { FakePasswordHasher } from "../../fakes/identity/services/fake-password-hasher.ts";
import { FakeRateLimiter } from "../../fakes/workspaces/services/fake-rate-limiter.ts";
import { FixedClock } from "../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../fakes/shared/services/sequential-id-generator.ts";
import { CompleteSignUpUseCase } from "../../../src/modules/identity/application/use-cases/complete-sign-up.use-case.ts";
import type { ICompleteSignUp } from "../../../src/modules/identity/application/ports/use-cases/complete-sign-up.use-case.port.ts";
import { IssueSessionUseCase } from "../../../src/modules/identity/application/use-cases/issue-session.use-case.ts";
import { RegisterInvitedUserUseCase } from "../../../src/modules/identity/application/use-cases/register-invited-user.use-case.ts";
import { PrismaIdentityLookupRepository } from "../../../src/modules/identity/infrastructure/repositories/prisma-identity-lookup.repository.ts";
import { PrismaIdentityTransaction } from "../../../src/modules/identity/infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import type {
  IInvitedAccount,
  IInvitedAccountRequest,
  IInvitedAccounts,
} from "../../../src/modules/workspaces/application/ports/services/invited-accounts.port.ts";
import type {
  IRedeemInvite,
  IRedeemInviteInput,
  IRedeemInviteResult,
} from "../../../src/modules/workspaces/application/ports/use-cases/invites/redeem-invite.use-case.port.ts";
import type { ISignUpWithInvite } from "../../../src/modules/workspaces/application/ports/use-cases/invites/sign-up-with-invite.use-case.port.ts";
import { ListMyInvitesUseCase } from "../../../src/modules/workspaces/application/use-cases/my-invites/list-my-invites.use-case.ts";
import { RedeemInviteUseCase } from "../../../src/modules/workspaces/application/use-cases/invites/redeem-invite.use-case.ts";
import { SignUpWithInviteUseCase } from "../../../src/modules/workspaces/application/use-cases/invites/sign-up-with-invite.use-case.ts";
import { PrismaWorkspacesTransaction } from "../../../src/modules/workspaces/infrastructure/repositories/prisma/prisma-workspaces-transaction.ts";
import { IdentityInvitedAccounts } from "../../../src/modules/workspaces/infrastructure/services/identity/identity-invited-accounts.ts";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { UserId } from "../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { RandomOpaqueTokenFactory } from "../../../src/shared/infrastructure/crypto/random-opaque-token-factory.ts";
import { createPrismaClient } from "../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { PrismaTransactionScope } from "../../../src/shared/infrastructure/prisma/transaction-scope.ts";

const NOW = new Date();
const MS_PER_MINUTE = 60_000;
const PAYLOAD_KEY = new Uint8Array(32).fill(7);
const EMAIL = "dave@example.com";
const PASSWORD = "correct horse battery staple";
const OWNER = "0190a1b2-0000-7000-8000-00000000000a";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const INVITE_A = "0190a1b2-0000-7000-8000-0000000000f1";
const INVITE_B = "0190a1b2-0000-7000-8000-0000000000f2";
const REQUEST_ID = "0190a1b2-0000-7000-8000-0000000000c1";
const LIMIT = { limit: 1000, windowSeconds: 60 };

type Table = "users" | "refresh_tokens" | "memberships" | "outbox_events";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function isCode(reason: unknown, code: string): boolean {
  return isDomainError(reason) && reason.code === code;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

class ThrowingAfterRedeem implements IRedeemInvite {
  readonly #real: IRedeemInvite;
  readonly #failure: Error;

  constructor(real: IRedeemInvite, failure: Error) {
    this.#real = real;
    this.#failure = failure;
  }

  async execute(input: IRedeemInviteInput): Promise<IRedeemInviteResult> {
    await this.#real.execute(input);
    throw this.#failure;
  }
}

class BeforeRegister implements IInvitedAccounts {
  readonly #real: IInvitedAccounts;
  readonly #before: () => Promise<unknown>;

  constructor(real: IInvitedAccounts, before: () => Promise<unknown>) {
    this.#real = real;
    this.#before = before;
  }

  async register<T>(request: IInvitedAccountRequest<T>): Promise<IInvitedAccount<T>> {
    await this.#before();
    return this.#real.register(request);
  }
}

describe("invite sign-up races with Postgres", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  const tokens = new RandomOpaqueTokenFactory();
  let admin: PrismaClient;
  let app: PrismaClient;
  let ids: SequentialIdGenerator;
  let clock: FixedClock;
  let scope: PrismaTransactionScope;
  let workspacesTransaction: PrismaWorkspacesTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, users, workspaces, outbox_events, idempotency_keys CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
      VALUES (${OWNER}::uuid, 'owner@example.com'::citext, 'Owner', 'stamp', now(), now())`;
    ids = new SequentialIdGenerator();
    clock = new FixedClock(NOW);
    scope = new PrismaTransactionScope(app);
    const settings = { emailPayloadKey: PAYLOAD_KEY, newId: () => ids.newId() };
    workspacesTransaction = new PrismaWorkspacesTransaction(app, settings, scope);
  });

  function identityTransaction(): PrismaIdentityTransaction {
    return new PrismaIdentityTransaction(
      app,
      { emailPayloadKey: PAYLOAD_KEY, newId: () => ids.newId() },
      scope,
    );
  }

  function issueSession(): IssueSessionUseCase {
    return new IssueSessionUseCase({
      tokens,
      accessTokens: new FakeAccessTokens({ clock, ttlSeconds: 900 }),
      ids,
      clock,
    });
  }

  function realAccounts(): IInvitedAccounts {
    const registerInvitedUser = new RegisterInvitedUserUseCase({
      transaction: identityTransaction(),
      lookup: new PrismaIdentityLookupRepository(app),
      passwords: new FakePasswordHasher(),
      ids,
      clock,
      issueSession: issueSession(),
    });
    return new IdentityInvitedAccounts({ registerInvitedUser });
  }

  function buildSignUp(
    options: { accounts?: IInvitedAccounts; redeemInvite?: IRedeemInvite } = {},
  ): ISignUpWithInvite {
    return new SignUpWithInviteUseCase({
      transaction: workspacesTransaction,
      accounts: options.accounts ?? realAccounts(),
      tokens,
      rateLimiter: new FakeRateLimiter(),
      clock,
      redeemInvite: options.redeemInvite ?? new RedeemInviteUseCase({ ids }),
      settings: { signUpPerIp: LIMIT, signUpPerToken: LIMIT },
    });
  }

  function buildComplete(): ICompleteSignUp {
    return new CompleteSignUpUseCase({
      transaction: identityTransaction(),
      passwords: new FakePasswordHasher(),
      tokens,
      ids,
      clock,
      issueSession: issueSession(),
    });
  }

  function signUpInput(token: string) {
    return { token, password: PASSWORD, displayName: "Dave", ip: null, userAgent: null };
  }

  async function seedWorkspace(id: string, slug: string): Promise<void> {
    await admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${id}::uuid, ${slug}, 'Seeded', 'active', ${OWNER}::uuid, now())`;
    await admin.$executeRaw`
      INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
      VALUES (${ids.newId()}::uuid, ${id}::uuid, ${OWNER}::uuid, 'owner', now())`;
  }

  async function seedInvite(
    id: string,
    workspaceId: string,
    email: string,
  ): Promise<{ token: string }> {
    const { value, hash } = tokens.create();
    const hex = Buffer.from(hash.toBytes()).toString("hex");
    await admin.$executeRaw`
      INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
      VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, 'viewer',
              decode(${hex}, 'hex'), now() + interval '3 days', ${OWNER}::uuid)`;
    return { token: value };
  }

  async function count(table: Table): Promise<number> {
    const queries = {
      users: () => admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM users`,
      refresh_tokens: () =>
        admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM refresh_tokens`,
      memberships: () => admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM memberships`,
      outbox_events: () =>
        admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM outbox_events`,
    };
    const rows = await queries[table]();
    return Number(rows[0]?.n);
  }

  async function acceptedBy(inviteId: string): Promise<string | null> {
    const rows = await admin.$queryRaw<{ acceptedBy: string | null }[]>`
      SELECT accepted_by::text AS "acceptedBy" FROM invites WHERE id = ${inviteId}::uuid`;
    return rows[0]?.acceptedBy ?? null;
  }

  async function expectNoAccount(): Promise<void> {
    expect(await count("users")).toBe(1);
    expect(await count("refresh_tokens")).toBe(0);
    expect(await count("memberships")).toBe(1);
    expect(await count("outbox_events")).toBe(0);
  }

  it("a failure after the user insert leaves no users row, no refresh token, no membership, no event", async () => {
    await seedWorkspace(WORKSPACE_A, "workspace-a");
    const { token } = await seedInvite(INVITE_A, WORKSPACE_A, EMAIL);
    const boom = new Error("boom");
    const signUp = buildSignUp({
      redeemInvite: new ThrowingAfterRedeem(new RedeemInviteUseCase({ ids }), boom),
    });

    const error = await rejectionOf(signUp.execute(signUpInput(token)));

    expect(error).toBe(boom);
    await expectNoAccount();
    expect(await acceptedBy(INVITE_A)).toBeNull();
  });

  it("the invite cancelled between pre-check and transaction gives VF_TOKEN_INVALID and no account", async () => {
    await seedWorkspace(WORKSPACE_A, "workspace-a");
    const { token } = await seedInvite(INVITE_A, WORKSPACE_A, EMAIL);
    const accounts = new BeforeRegister(
      realAccounts(),
      () => admin.$executeRaw`DELETE FROM invites WHERE id = ${INVITE_A}::uuid`,
    );

    const error = await rejectionOf(buildSignUp({ accounts }).execute(signUpInput(token)));

    expect(isCode(error, ErrorCodes.TOKEN_INVALID)).toBe(true);
    await expectNoAccount();
  });

  it("two concurrent invite sign-ups with one token: one 201, one VF_CONFLICT; one user, one membership", async () => {
    await seedWorkspace(WORKSPACE_A, "workspace-a");
    const { token } = await seedInvite(INVITE_A, WORKSPACE_A, EMAIL);
    const signUp = buildSignUp();

    const results = await Promise.allSettled([
      signUp.execute(signUpInput(token)),
      signUp.execute(signUpInput(token)),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isCode(rejected[0]?.reason, ErrorCodes.CONFLICT)).toBe(true);
    expect(await count("users")).toBe(2);
    expect(await count("memberships")).toBe(2);
    expect(await count("refresh_tokens")).toBe(1);
    expect(await acceptedBy(INVITE_A)).toBe(fulfilled[0]?.value.user.userId);
  });

  it("invite sign-up racing complete sign-up for one email: exactly one user; if invite sign-up loses, its invite stays open", async () => {
    await seedWorkspace(WORKSPACE_A, "workspace-a");
    const { token } = await seedInvite(INVITE_A, WORKSPACE_A, EMAIL);
    const link = tokens.create();
    await admin.$executeRaw`
      INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
      VALUES (${REQUEST_ID}::uuid, ${EMAIL}::citext, ${Buffer.from(link.hash.toBytes())},
              ${new Date(NOW.getTime() + 30 * MS_PER_MINUTE)}::timestamptz, ${NOW}::timestamptz)`;

    const [inviteResult, completeResult] = await Promise.allSettled([
      buildSignUp().execute(signUpInput(token)),
      buildComplete().execute({
        token: link.value,
        password: PASSWORD,
        displayName: "Dave",
        ip: null,
        userAgent: null,
      }),
    ]);

    expect(await count("users")).toBe(2);
    if (inviteResult.status === "fulfilled") {
      expect(completeResult.status).toBe("rejected");
      expect(await acceptedBy(INVITE_A)).toBe(inviteResult.value.user.userId);
    } else {
      expect(completeResult.status).toBe("fulfilled");
      expect(isCode(inviteResult.reason, ErrorCodes.CONFLICT)).toBe(true);
      expect(await acceptedBy(INVITE_A)).toBeNull();
    }
  });

  it("two invite sign-ups for one email from two workspaces: one account; the other invite stays open and is listed by GET /me/invites", async () => {
    await seedWorkspace(WORKSPACE_A, "workspace-a");
    await seedWorkspace(WORKSPACE_B, "workspace-b");
    const first = await seedInvite(INVITE_A, WORKSPACE_A, EMAIL);
    const second = await seedInvite(INVITE_B, WORKSPACE_B, EMAIL);
    const signUp = buildSignUp();

    const results = await Promise.allSettled([
      signUp.execute(signUpInput(first.token)),
      signUp.execute(signUpInput(second.token)),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isCode(rejected[0]?.reason, ErrorCodes.CONFLICT)).toBe(true);
    const winner = fulfilled[0]?.value;
    if (winner === undefined) {
      throw new Error("test setup: no winning sign-up");
    }
    const loserInviteId = winner.workspaceId === WORKSPACE_A ? INVITE_B : INVITE_A;
    expect(await count("users")).toBe(2);
    expect(await acceptedBy(loserInviteId)).toBeNull();

    const listed = await new ListMyInvitesUseCase({ transaction: workspacesTransaction }).execute({
      userId: UserId.create(winner.user.userId),
    });

    expect(listed.items.map((item) => item.inviteId.value)).toEqual([loserInviteId]);
  });
});
