import { decodeConfigChanged } from "@vetoflux/events";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { User } from "../../../../src/modules/identity/domain/entities/user.entity.ts";
import { DisplayName } from "../../../../src/modules/identity/domain/value-objects/display-name.value-object.ts";
import { PasswordHash } from "../../../../src/modules/identity/domain/value-objects/password-hash.value-object.ts";
import { PrismaIdentityTransaction } from "../../../../src/modules/identity/infrastructure/repositories/prisma/prisma-identity-transaction.ts";
import { AcceptInviteUseCase } from "../../../../src/modules/workspaces/application/use-cases/invites/accept-invite.use-case.ts";
import { RedeemInviteUseCase } from "../../../../src/modules/workspaces/application/use-cases/invites/redeem-invite.use-case.ts";
import { CreateWorkspaceUseCase } from "../../../../src/modules/workspaces/application/use-cases/workspaces/create-workspace.use-case.ts";
import type { CreateWorkspace } from "../../../../src/modules/workspaces/application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import { ListMyWorkspacesUseCase } from "../../../../src/modules/workspaces/application/use-cases/workspaces/list-my-workspaces.use-case.ts";
import { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import { Workspace } from "../../../../src/modules/workspaces/domain/entities/workspace.entity.ts";
import { WorkspacesErrors } from "../../../../src/modules/workspaces/domain/errors/workspaces.errors.ts";
import { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { TimeZone } from "../../../../src/modules/workspaces/domain/value-objects/time-zone.value-object.ts";
import { WorkspaceName } from "../../../../src/modules/workspaces/domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../../src/modules/workspaces/domain/value-objects/workspace-slug.value-object.ts";
import { MembershipId } from "../../../../src/modules/workspaces/domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../../src/modules/workspaces/domain/value-objects/role.value-object.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { PrismaWorkspacesTransaction } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma/prisma-workspaces-transaction.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { SharedErrors } from "../../../../src/shared/domain/errors/shared.errors.ts";
import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { PrismaTransactionScope } from "../../../../src/shared/infrastructure/prisma/transaction-scope.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { FakeOpaqueTokenFactory } from "../../../fakes/shared/services/fake-opaque-token-factory.ts";
import { FixedClock } from "../../../fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../fakes/shared/services/sequential-id-generator.ts";
import { InMemoryUserDirectory } from "../../../fakes/workspaces/services/in-memory-user-directory.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const INVITE_ID = "0190a1b2-0000-7000-8000-0000000000f1";
const USER_NEW = "0190a1b2-0000-7000-8000-00000000000d";
const INVITE_B_ID = "0190a1b2-0000-7000-8000-0000000000f2";
const EMAIL_C = "carol@example.com";
const EMAIL_NEW = "dave@example.com";
const PASSWORD_HASH = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaC1hLWhhc2gtYQ";
const IP = "203.0.113.7";
const PAYLOAD_KEY = new Uint8Array(32).fill(9);
const SETTINGS = ["app.user_id", "app.workspace_id", "app.invite_token_hash"] as const;

interface CountRow {
  n: bigint;
}

interface EventRow {
  eventType: string;
  topic: string;
  workspaceId: string;
  payload: Uint8Array;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

describe("PrismaWorkspacesTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;
  let ids: SequentialIdGenerator;
  let clock: FixedClock;
  let scope: PrismaTransactionScope;
  let transaction: PrismaWorkspacesTransaction;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 1 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces, outbox_events, idempotency_keys CASCADE`;
    await admin.$executeRaw`
      INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
      VALUES (${USER_A}::uuid, 'alice@example.com'::citext, 'Alice', 'stamp', now(), now()),
             (${USER_B}::uuid, 'bob@example.com'::citext, 'Bob', 'stamp', now(), now()),
             (${USER_C}::uuid, ${EMAIL_C}::citext, 'Carol', 'stamp', now(), now())`;
    ids = new SequentialIdGenerator();
    clock = new FixedClock(new Date());
    scope = new PrismaTransactionScope(app);
    transaction = new PrismaWorkspacesTransaction(
      app,
      {
        emailPayloadKey: PAYLOAD_KEY,
        newId: () => ids.newId(),
      },
      scope,
    );
  });

  function seedWorkspace(id: string, slug: string, createdBy: string, status = "active") {
    return admin.$executeRaw`
      INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
      VALUES (${id}::uuid, ${slug}, 'Seeded', ${status}, ${createdBy}::uuid, now())`;
  }

  function seedMembership(id: string, workspaceId: string, userId: string, role: string) {
    return admin.$executeRaw`
      INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
      VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role}, now())`;
  }

  function seedInvite(workspaceId: string, tokenHashHex: string, role: string) {
    return admin.$executeRaw`
      INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
      VALUES (${INVITE_ID}::uuid, ${workspaceId}::uuid, ${EMAIL_C}::citext, ${role},
              decode(${tokenHashHex}, 'hex'), now() + interval '3 days', ${USER_A}::uuid)`;
  }

  async function count(table: "memberships" | "workspaces" | "outbox_events" | "idempotency_keys") {
    const queries = {
      memberships: () => admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM memberships`,
      workspaces: () => admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM workspaces`,
      outbox_events: () => admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM outbox_events`,
      idempotency_keys: () =>
        admin.$queryRaw<CountRow[]>`SELECT count(*) AS n FROM idempotency_keys`,
    };
    const rows = await queries[table]();
    return rows[0]?.n;
  }

  function events(): Promise<EventRow[]> {
    return admin.$queryRaw<EventRow[]>`
      SELECT event_type AS "eventType", topic, workspace_id::text AS "workspaceId", payload
      FROM outbox_events`;
  }

  function createWorkspace(): CreateWorkspace {
    return new CreateWorkspaceUseCase({
      transaction,
      ids,
      clock,
      settings: { workspacesPerUser: 5 },
    });
  }

  function inviteSetup(workspaceStatus: string, role = "approver") {
    const tokens = new FakeOpaqueTokenFactory();
    const token = tokens.create();
    const users = new InMemoryUserDirectory();
    users.add({
      userId: UserId.create(USER_C),
      email: EmailAddress.create(EMAIL_C),
      displayName: "Carol",
    });
    const hex = Buffer.from(token.hash.toBytes()).toString("hex");
    const acceptInvite = new AcceptInviteUseCase({
      transaction,
      users,
      tokens,
      clock,
      redeemInvite: new RedeemInviteUseCase({ ids }),
    });
    const seeded = (async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A, workspaceStatus);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      await seedInvite(WORKSPACE_A, hex, role);
    })();
    return { token, acceptInvite, seeded, hashBytes: token.hash };
  }

  describe("asNewWorkspace", () => {
    it("CreateWorkspace stores the workspace, the owner membership and a workspace.created event", async () => {
      const result = await createWorkspace().execute({
        userId: UserId.create(USER_A),
        slug: "acme",
        name: "Acme",
        ip: IP,
      });

      expect(await count("workspaces")).toBe(1n);
      const members = await admin.$queryRaw<
        { role: string; userId: string; workspaceId: string }[]
      >`
        SELECT role, user_id::text AS "userId", workspace_id::text AS "workspaceId" FROM memberships`;
      expect(members).toEqual([{ role: "owner", userId: USER_A, workspaceId: result.id }]);
      const stored = await events();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.eventType).toBe("workspace.created");
      expect(stored[0]?.workspaceId).toBe(result.id);
      expect(decodeConfigChanged(new Uint8Array(stored[0]?.payload ?? [])).entityId).toBe(
        result.id,
      );
    });

    it("rolls back the idempotency key, membership and event when the slug is taken", async () => {
      await seedWorkspace(WORKSPACE_B, "acme", USER_B);

      const error = await rejectionOf(
        createWorkspace().execute({
          userId: UserId.create(USER_A),
          slug: "acme",
          name: "Acme",
          ip: IP,
          idempotency: { key: "key-1", requestHash: new Uint8Array(32).fill(1) },
        }),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_CONFLICT");
      expect(await count("workspaces")).toBe(1n);
      expect(await count("memberships")).toBe(0n);
      expect(await count("outbox_events")).toBe(0n);
      expect(await count("idempotency_keys")).toBe(0n);
    });
  });

  describe("an error thrown inside work", () => {
    const boom = new Error("boom");

    it("asNewWorkspace: rolls back the workspace and the event, and rethrows the same error", async () => {
      const id = WorkspaceId.create(WORKSPACE_A);
      const user = UserId.create(USER_A);

      const error = await rejectionOf(
        transaction.asNewWorkspace(id, user, async (r) => {
          const now = clock.now();
          await r.workspaces.add(
            Workspace.create({
              id,
              slug: WorkspaceSlug.create("rolled-back"),
              name: WorkspaceName.create("Rolled Back"),
              timeZone: TimeZone.create("UTC"),
              createdBy: user,
              now,
            }),
          );
          await r.memberships.add(
            Membership.grantOwner({
              id: MembershipId.create(ids.newId()),
              workspaceId: id,
              userId: user,
              now,
            }),
          );
          await r.configChanges.record({
            workspaceId: id,
            eventType: "workspace.created",
            entityType: "workspace",
            entityId: id.value,
            actorUserId: user,
            actorIp: IP,
            changedFields: ["slug"],
            summary: "Workspace created.",
            occurredAt: now,
          });
          throw boom;
        }),
      );

      expect(error).toBe(boom);
      expect(await count("workspaces")).toBe(0n);
      expect(await count("memberships")).toBe(0n);
      expect(await count("outbox_events")).toBe(0n);
    });

    it("asWorkspace: rolls back a role change and an event, and rethrows the same error", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      const id = WorkspaceId.create(WORKSPACE_A);

      const error = await rejectionOf(
        transaction.asWorkspace({ workspaceId: id, userId: UserId.create(USER_A) }, async (r) => {
          const own = await r.memberships.findByUser(id, UserId.create(USER_A));
          if (own === null) {
            throw new Error("test setup: no membership for USER_A");
          }
          own.changeRole(Role.create("admin"), clock.now());
          await r.memberships.save(own);
          await r.configChanges.record({
            workspaceId: id,
            eventType: "membership.added",
            entityType: "membership",
            entityId: INVITE_ID,
            actorUserId: UserId.create(USER_A),
            actorIp: IP,
            changedFields: ["role"],
            summary: "x",
            occurredAt: clock.now(),
          });
          throw boom;
        }),
      );

      expect(error).toBe(boom);
      const roles = await admin.$queryRaw<{ role: string }[]>`
        SELECT role FROM memberships WHERE workspace_id = ${WORKSPACE_A}::uuid`;
      expect(roles).toEqual([{ role: "owner" }]);
      expect(await count("outbox_events")).toBe(0n);
    });

    it("asInviteToken: rolls back the membership, the accepted invite and the event, and rethrows the same error", async () => {
      const { seeded, hashBytes } = inviteSetup("active");
      await seeded;
      const user = UserId.create(USER_C);

      const error = await rejectionOf(
        transaction.asInviteToken(user, hashBytes, async (r) => {
          const invite = await r.invites.findByHashForUpdate(hashBytes);
          if (invite === null) {
            throw new Error("test setup: the seeded invite was not found");
          }
          invite.accept({
            userId: user,
            userEmail: EmailAddress.create(EMAIL_C),
            now: clock.now(),
          });
          const membership = Membership.fromInvite({
            id: MembershipId.create(ids.newId()),
            invite,
            userId: user,
            now: clock.now(),
          });
          await r.memberships.add(membership);
          await r.invites.save(invite);
          await r.configChanges.record({
            workspaceId: invite.workspaceId,
            eventType: "membership.added",
            entityType: "membership",
            entityId: membership.id.value,
            actorUserId: user,
            actorIp: IP,
            changedFields: ["role"],
            summary: "x",
            occurredAt: clock.now(),
          });
          throw boom;
        }),
      );

      expect(error).toBe(boom);
      expect(await count("memberships")).toBe(1n);
      expect(await count("outbox_events")).toBe(0n);
      const invite = await admin.$queryRaw<{ acceptedAt: Date | null }[]>`
        SELECT accepted_at AS "acceptedAt" FROM invites WHERE id = ${INVITE_ID}::uuid`;
      expect(invite[0]?.acceptedAt).toBeNull();
    });
  });

  describe("asUser", () => {
    it("shows the user only their own workspaces", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedWorkspace(WORKSPACE_B, "workspace-b", USER_B);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      await seedMembership(ids.newId(), WORKSPACE_B, USER_B, "owner");

      const result = await new ListMyWorkspacesUseCase({ transaction }).execute({
        userId: UserId.create(USER_A),
      });

      expect(result.items.map((item) => item.workspace.id.value)).toEqual([WORKSPACE_A]);
      expect(result.items[0]?.role.value).toBe("owner");
    });
  });

  describe("asWorkspace", () => {
    it("with workspace A, cannot see workspace B or its memberships", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedWorkspace(WORKSPACE_B, "workspace-b", USER_B);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      await seedMembership(ids.newId(), WORKSPACE_B, USER_B, "owner");
      const user = UserId.create(USER_A);

      const seen = await transaction.asWorkspace(
        { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: user },
        async (r) => ({
          own: await r.workspaces.findById(WorkspaceId.create(WORKSPACE_A)),
          other: await r.workspaces.findById(WorkspaceId.create(WORKSPACE_B)),
          otherMember: await r.memberships.findByUser(
            WorkspaceId.create(WORKSPACE_B),
            UserId.create(USER_B),
          ),
        }),
      );

      expect(seen.own?.id.value).toBe(WORKSPACE_A);
      expect(seen.other).toBeNull();
      expect(seen.otherMember).toBeNull();
    });
  });

  describe("asInviteToken", () => {
    it("AcceptInvite creates the membership with the invite's role, marks the invite accepted and writes a membership.added event", async () => {
      const { token, acceptInvite, seeded } = inviteSetup("active", "approver");
      await seeded;

      const result = await acceptInvite.execute({
        userId: UserId.create(USER_C),
        token: token.value,
        ip: IP,
      });

      expect(result).toEqual({ workspaceId: WORKSPACE_A, role: "approver" });
      const members = await admin.$queryRaw<{ role: string }[]>`
        SELECT role FROM memberships WHERE user_id = ${USER_C}::uuid`;
      expect(members).toEqual([{ role: "approver" }]);
      const invite = await admin.$queryRaw<{ acceptedBy: string | null }[]>`
        SELECT accepted_by::text AS "acceptedBy" FROM invites WHERE id = ${INVITE_ID}::uuid`;
      expect(invite[0]?.acceptedBy).toBe(USER_C);
      const stored = await events();
      expect(stored).toHaveLength(1);
      expect(stored[0]?.eventType).toBe("membership.added");
      expect(stored[0]?.workspaceId).toBe(WORKSPACE_A);
    });

    it("AcceptInvite for a suspended workspace fails with VF_TOKEN_INVALID and writes nothing", async () => {
      const { token, acceptInvite, seeded } = inviteSetup("suspended");
      await seeded;

      const error = await rejectionOf(
        acceptInvite.execute({ userId: UserId.create(USER_C), token: token.value, ip: IP }),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_TOKEN_INVALID");
      expect(await count("memberships")).toBe(1n);
      expect(await count("outbox_events")).toBe(0n);
      const invite = await admin.$queryRaw<{ acceptedAt: Date | null }[]>`
        SELECT accepted_at AS "acceptedAt" FROM invites WHERE id = ${INVITE_ID}::uuid`;
      expect(invite[0]?.acceptedAt).toBeNull();
    });
  });

  function tokenHash(fill: number): TokenHash {
    return TokenHash.create(new Uint8Array(32).fill(fill));
  }

  function hexOf(fill: number): string {
    return Buffer.from(new Uint8Array(32).fill(fill)).toString("hex");
  }

  function seedInviteFor(id: string, workspaceId: string, email: string, fill: number) {
    return admin.$executeRaw`
      INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, created_by)
      VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, 'viewer',
              decode(${hexOf(fill)}, 'hex'), now() + interval '3 days', ${USER_A}::uuid)`;
  }

  describe("asUser myInvites", () => {
    it("asUser exposes myInvites scoped to the caller", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedWorkspace(WORKSPACE_B, "workspace-b", USER_A);
      await seedInviteFor(INVITE_ID, WORKSPACE_A, EMAIL_C, 1);
      await seedInviteFor(INVITE_B_ID, WORKSPACE_B, "bob@example.com", 2);

      const page = await transaction.asUser(UserId.create(USER_C), (r) =>
        r.myInvites.list(Pagination.create(1, 50)),
      );

      expect(page.totalItems).toBe(1);
      expect(page.items.map((item) => item.inviteId.value)).toEqual([INVITE_ID]);
    });
  });

  describe("asInviteTokenHolder", () => {
    it("asInviteTokenHolder sees only the one invite and its workspace; no other invite, membership or workspace", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedWorkspace(WORKSPACE_B, "workspace-b", USER_B);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      await seedMembership(ids.newId(), WORKSPACE_B, USER_B, "owner");
      await seedInviteFor(INVITE_ID, WORKSPACE_A, EMAIL_C, 1);
      await seedInviteFor(INVITE_B_ID, WORKSPACE_B, EMAIL_C, 2);

      const seen = await transaction.asInviteTokenHolder(tokenHash(1), async (r) => ({
        keys: Object.keys(r).sort(),
        own: await r.invites.findByHash(tokenHash(1)),
        otherInvite: await r.invites.findByHash(tokenHash(2)),
        ownWorkspace: await r.workspaces.findById(WorkspaceId.create(WORKSPACE_A)),
        otherWorkspace: await r.workspaces.findById(WorkspaceId.create(WORKSPACE_B)),
      }));

      expect(seen.keys).toEqual(["inviters", "invites", "workspaces"]);
      expect(seen.own?.id.value).toBe(INVITE_ID);
      expect(seen.otherInvite).toBeNull();
      expect(seen.ownWorkspace?.id.value).toBe(WORKSPACE_A);
      expect(seen.otherWorkspace).toBeNull();
    });

    it("asInviteTokenHolder names the inviter only while they are a member of the invite's workspace", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      const membership = ids.newId();
      await seedMembership(membership, WORKSPACE_A, USER_A, "owner");
      await seedInviteFor(INVITE_ID, WORKSPACE_A, EMAIL_C, 1);

      const whileMember = await transaction.asInviteTokenHolder(tokenHash(1), (r) =>
        r.inviters.displayNameOfHeldInvite(),
      );
      await admin.$executeRaw`DELETE FROM memberships WHERE id = ${membership}::uuid`;
      const afterLeaving = await transaction.asInviteTokenHolder(tokenHash(1), (r) =>
        r.inviters.displayNameOfHeldInvite(),
      );

      expect(whileMember).toBe("Alice");
      expect(afterLeaving).toBeNull();
    });

    it("asInviteTokenHolder sets no user or workspace, and nothing leaks afterwards", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedInviteFor(INVITE_ID, WORKSPACE_A, EMAIL_C, 1);

      await transaction.asInviteTokenHolder(tokenHash(1), (r) =>
        r.invites.findByHash(tokenHash(1)),
      );
      const settings = await app.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ u: string | null; w: string | null; i: string | null }[]>`
          SELECT current_setting('app.user_id', true) AS u,
                 current_setting('app.workspace_id', true) AS w,
                 current_setting('app.invite_token_hash', true) AS i`;
        return rows[0];
      });

      expect([settings?.u ?? "", settings?.w ?? "", settings?.i ?? ""]).toEqual(["", "", ""]);
    });
  });

  describe("withinInviteSignUp", () => {
    function newUser(): User {
      return User.registerWithPassword({
        id: UserId.create(USER_NEW),
        email: EmailAddress.create(EMAIL_NEW),
        displayName: DisplayName.create("Dave New"),
        passwordHash: PasswordHash.create(PASSWORD_HASH),
        securityStamp: "stamp",
        now: new Date(),
      });
    }

    function identityTransaction(): PrismaIdentityTransaction {
      return new PrismaIdentityTransaction(
        app,
        { emailPayloadKey: PAYLOAD_KEY, newId: () => ids.newId() },
        scope,
      );
    }

    async function seedNewUserInvite(): Promise<void> {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await seedMembership(ids.newId(), WORKSPACE_A, USER_A, "owner");
      await seedInviteFor(INVITE_ID, WORKSPACE_A, EMAIL_NEW, 1);
    }

    async function storedState() {
      const users = await admin.$queryRaw<CountRow[]>`
        SELECT count(*) AS n FROM users WHERE id = ${USER_NEW}::uuid`;
      const members = await admin.$queryRaw<CountRow[]>`
        SELECT count(*) AS n FROM memberships WHERE user_id = ${USER_NEW}::uuid`;
      const invite = await admin.$queryRaw<{ acceptedBy: string | null }[]>`
        SELECT accepted_by::text AS "acceptedBy" FROM invites WHERE id = ${INVITE_ID}::uuid`;
      return { users: users[0]?.n, members: members[0]?.n, acceptedBy: invite[0]?.acceptedBy };
    }

    it("withinInviteSignUp refuses with no open scope and with a different app.user_id", async () => {
      let ran = false;
      const work = () => {
        ran = true;
        return Promise.resolve("ran");
      };

      const noScope = await rejectionOf(
        transaction.withinInviteSignUp(UserId.create(USER_C), tokenHash(1), work),
      );
      const mismatch = await rejectionOf(
        scope.run({ userId: USER_B }, () =>
          transaction.withinInviteSignUp(UserId.create(USER_C), tokenHash(1), work),
        ),
      );

      expect(noScope).toMatchObject({
        code: ErrorCodes.INTERNAL,
        message: SharedErrors.noOpenTransactionScope().message,
      });
      expect(mismatch).toMatchObject({
        code: ErrorCodes.INTERNAL,
        message: WorkspacesErrors.inviteSignUpOutsideTransaction().message,
      });
      expect(ran).toBe(false);
    });

    it("withinInviteSignUp rolls back when the invite is not accepted by the new user at the end", async () => {
      await seedNewUserInvite();
      const user = newUser();

      const error = await rejectionOf(
        identityTransaction().asNewInvitedUser(user.id, async (identity) => {
          await identity.users.add(user);
          return transaction.withinInviteSignUp(user.id, tokenHash(1), () =>
            Promise.resolve("no-op"),
          );
        }),
      );

      expect(error).toMatchObject({
        code: ErrorCodes.INTERNAL,
        message: WorkspacesErrors.inviteSignUpNotRedeemed().message,
      });
      expect(await storedState()).toEqual({ users: 0n, members: 0n, acceptedBy: null });
    });

    it("withinInviteSignUp commits the user, the membership and the accepted invite when the work redeems", async () => {
      await seedNewUserInvite();
      const user = newUser();
      const redeem = new RedeemInviteUseCase({ ids });

      const joined = await identityTransaction().asNewInvitedUser(user.id, async (identity) => {
        await identity.users.add(user);
        return transaction.withinInviteSignUp(user.id, tokenHash(1), async (r) => {
          const invite = await r.invites.findByHashForUpdate(tokenHash(1));
          if (invite === null) {
            throw new Error("test setup: the seeded invite was not found");
          }
          return redeem.execute({
            invite,
            userId: user.id,
            userEmail: user.email,
            ip: null,
            now: clock.now(),
            repositories: r,
          });
        });
      });

      expect(joined).toEqual({ workspaceId: WORKSPACE_A, role: "viewer" });
      expect(await storedState()).toEqual({ users: 1n, members: 1n, acceptedBy: USER_NEW });
    });
  });

  describe("settings do not leak to the next transaction on the same connection", () => {
    async function leakedSettings(): Promise<(string | null)[]> {
      return app.$transaction(async (tx) => {
        const values: (string | null)[] = [];
        for (const name of SETTINGS) {
          const rows = await tx.$queryRaw<{ v: string | null }[]>`
            SELECT current_setting(${name}, true) AS v`;
          values.push(rows[0]?.v ?? null);
        }
        return values;
      });
    }

    function noneSet(values: (string | null)[]): boolean {
      return values.every((value) => value === null || value === "");
    }

    it("after asInviteToken", async () => {
      const { acceptInvite, token, seeded } = inviteSetup("active");
      await seeded;
      await acceptInvite.execute({ userId: UserId.create(USER_C), token: token.value, ip: IP });

      expect(noneSet(await leakedSettings())).toBe(true);
    });

    it("after asWorkspace", async () => {
      await seedWorkspace(WORKSPACE_A, "workspace-a", USER_A);
      await transaction.asWorkspace(
        { workspaceId: WorkspaceId.create(WORKSPACE_A), userId: UserId.create(USER_A) },
        (r) => r.workspaces.findById(WorkspaceId.create(WORKSPACE_A)),
      );

      expect(noneSet(await leakedSettings())).toBe(true);
    });
  });
});
