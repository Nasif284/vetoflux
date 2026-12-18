import { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { DomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { Invite } from "../../../../src/modules/workspaces/domain/entities/invite.entity.ts";
import { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import { InviteId } from "../../../../src/modules/workspaces/domain/value-objects/invite-id.value-object.ts";
import { InviteRole } from "../../../../src/modules/workspaces/domain/value-objects/invite-role.value-object.ts";
import { MembershipId } from "../../../../src/modules/workspaces/domain/value-objects/membership-id.value-object.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { PrismaInviteRepository } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma-invite.repository.ts";
import { PrismaMembershipRepository } from "../../../../src/modules/workspaces/infrastructure/repositories/prisma-membership.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { EmailAddress } from "../../../../src/shared/domain/value-objects/email-address.value-object.ts";
import { TokenHash } from "../../../../src/shared/domain/value-objects/token-hash.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  setInviteTokenHash,
  withUser,
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";

const DAY_MS = 24 * 60 * 60 * 1000;

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function hashBytes(fill: number): Uint8Array {
  return new Uint8Array(32).fill(fill);
}

function hashHex(fill: number): string {
  return Buffer.from(hashBytes(fill)).toString("hex");
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function seedUser(admin: PrismaClient, id: string, email: string): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO users (id, email, display_name, security_stamp, email_verified_at, updated_at)
    VALUES (${id}::uuid, ${email}::citext, 'Test User', 'stamp', now(), now())`;
}

function seedWorkspace(
  admin: PrismaClient,
  id: string,
  slug: string,
  createdBy: string,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Seeded Workspace', 'active', ${createdBy}::uuid, now())`;
}

interface SeedInviteOptions {
  createdAt?: Date;
  expiresAt?: Date;
  acceptedAt?: Date | null;
  createdBy?: string | null;
}

function seedInvite(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  email: string,
  hashFill: number,
  options: SeedInviteOptions = {},
): Promise<number> {
  const createdAt = options.createdAt ?? new Date();
  const expiresAt = options.expiresAt ?? new Date(createdAt.getTime() + 3 * DAY_MS);
  const acceptedAt = options.acceptedAt ?? null;
  const createdBy = options.createdBy === undefined ? USER_A : options.createdBy;
  return admin.$executeRaw`
    INSERT INTO invites (id, workspace_id, email, role, token_hash, expires_at, accepted_at,
                         created_by, created_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${email}::citext, 'viewer',
            decode(${hashHex(hashFill)}, 'hex'), ${expiresAt}::timestamptz,
            ${acceptedAt}::timestamptz, ${createdBy}::uuid, ${createdAt}::timestamptz)`;
}

function newInvite(
  id: string,
  workspaceId: string,
  email: string,
  hashFill: number,
  role = "viewer",
): Invite {
  return Invite.issue({
    id: InviteId.create(id),
    workspaceId: WorkspaceId.create(workspaceId),
    email: EmailAddress.create(email),
    role: InviteRole.create(role),
    tokenHash: TokenHash.create(hashBytes(hashFill)),
    createdBy: UserId.create(USER_A),
    now: new Date(),
  });
}

interface StoredInvite {
  email: string;
  role: string;
  tokenHashHex: string;
  expiresAt: Date;
  createdAt: Date;
  createdBy: string | null;
  acceptedAt: Date | null;
  acceptedBy: string | null;
}

async function readStored(admin: PrismaClient, id: string): Promise<StoredInvite | null> {
  const rows = await admin.$queryRaw<StoredInvite[]>`
    SELECT email::text AS email, role, encode(token_hash, 'hex') AS "tokenHashHex",
           expires_at AS "expiresAt", created_at AS "createdAt", created_by::text AS "createdBy",
           accepted_at AS "acceptedAt", accepted_by::text AS "acceptedBy"
    FROM invites WHERE id = ${id}::uuid`;
  return rows[0] ?? null;
}

async function rejectionOrNull(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  return null;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  const error = await rejectionOrNull(work);
  if (error === null) {
    throw new Error("expected the promise to reject");
  }
  return error;
}

function requireInvite(invite: Invite | null): Invite {
  if (invite === null) {
    throw new Error("expected the invite to exist");
  }
  return invite;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface Gate {
  opened: Promise<void>;
  open: () => void;
}

function newGate(): Gate {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

describe("PrismaInviteRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  function connect(url: string, maxConnections?: number): PrismaClient {
    const client = createPrismaClient(url, { maxConnections });
    clients.push(client);
    return client;
  }

  beforeAll(() => {
    admin = connect(adminUrl);
    app = connect(requireUrl(urls, "s4_app"), 4);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`TRUNCATE users, workspaces CASCADE`;
    await seedUser(admin, USER_A, "alice@example.com");
    await seedUser(admin, USER_B, "bob@example.com");
    await seedUser(admin, USER_C, "carol@example.com");
    await seedWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
    await seedWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
  });

  function inWorkspace<T>(
    workspaceId: string,
    work: (repository: PrismaInviteRepository, tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId, userId: USER_A }, (tx) =>
      work(new PrismaInviteRepository(tx), tx),
    );
  }

  function withToken<T>(
    userId: string,
    hashFill: number,
    work: (tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withUser(app, userId, async (tx) => {
      await setInviteTokenHash(tx, hashBytes(hashFill));
      return work(tx);
    });
  }

  describe("add", () => {
    it("stores the invite, and findByIdForUpdate reads back every field", async () => {
      const invite = newInvite(rowId(1), WORKSPACE_A, "bob@example.com", 1, "approver");

      await inWorkspace(WORKSPACE_A, (r) => r.add(invite));
      const found = requireInvite(
        await inWorkspace(WORKSPACE_A, (r) =>
          r.findByIdForUpdate(WorkspaceId.create(WORKSPACE_A), InviteId.create(rowId(1))),
        ),
      );

      expect(found.id.value).toBe(rowId(1));
      expect(found.workspaceId.value).toBe(WORKSPACE_A);
      expect(found.email.value).toBe("bob@example.com");
      expect(found.role.value).toBe("approver");
      expect(Buffer.from(found.tokenHash.toBytes()).toString("hex")).toBe(hashHex(1));
      expect(found.createdBy.value).toBe(USER_A);
      expect(Math.abs(found.createdAt.getTime() - invite.createdAt.getTime())).toBeLessThan(60_000);
      expect(found.expiresAt.getTime()).toBe(invite.expiresAt.getTime());
      expect(found.acceptedAt).toBeNull();
      expect(found.acceptedBy).toBeNull();
    });

    it("refuses a second open invite for the same email in one workspace, ignoring case, with VF_CONFLICT and no cause", async () => {
      await inWorkspace(WORKSPACE_A, (r) =>
        r.add(newInvite(rowId(1), WORKSPACE_A, "Bob@Example.com", 1)),
      );

      const error = await rejectionOf(
        inWorkspace(WORKSPACE_A, (r) =>
          r.add(newInvite(rowId(2), WORKSPACE_A, "bob@example.com", 2)),
        ),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_CONFLICT");
      expect((error as DomainError).cause).toBeUndefined();
      expect(await readStored(admin, rowId(2))).toBeNull();
    });

    it("allows a new invite for an email whose earlier invite was accepted", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);
      await admin.$executeRaw`
        UPDATE invites SET accepted_at = now(), accepted_by = ${USER_B}::uuid
        WHERE id = ${rowId(1)}::uuid`;

      await inWorkspace(WORKSPACE_A, (r) =>
        r.add(newInvite(rowId(2), WORKSPACE_A, "bob@example.com", 2)),
      );

      expect(await readStored(admin, rowId(2))).not.toBeNull();
    });

    it("lets exactly one of two concurrent invites for the same email through", async () => {
      const firstAdded = newGate();
      const release = newGate();

      const first = rejectionOrNull(
        inWorkspace(WORKSPACE_A, async (r) => {
          await r.add(newInvite(rowId(1), WORKSPACE_A, "bob@example.com", 1));
          firstAdded.open();
          await release.opened;
        }),
      );
      await firstAdded.opened;
      const second = rejectionOrNull(
        inWorkspace(WORKSPACE_A, (r) =>
          r.add(newInvite(rowId(2), WORKSPACE_A, "Bob@Example.com", 2)),
        ),
      );
      await pause(200);
      release.open();

      const outcomes = await Promise.all([first, second]);

      const failures = outcomes.filter((outcome) => outcome !== null);
      expect(failures).toHaveLength(1);
      expect(failures[0]).toBeInstanceOf(DomainError);
      expect((failures[0] as DomainError).code).toBe("VF_CONFLICT");
      const rows = await admin.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM invites WHERE workspace_id = ${WORKSPACE_A}::uuid`;
      expect(rows[0]?.n).toBe(1n);
    });
  });

  describe("findOpenByEmail", () => {
    const find = (workspaceId: string, email: string): Promise<Invite | null> =>
      inWorkspace(WORKSPACE_A, (r) =>
        r.findOpenByEmail(WorkspaceId.create(workspaceId), EmailAddress.create(email)),
      );

    it("finds the open invite, ignoring the case of the email", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);

      const found = await find(WORKSPACE_A, "BOB@Example.COM");

      expect(requireInvite(found).id.value).toBe(rowId(1));
    });

    it("returns an expired invite that was never accepted", async () => {
      const createdAt = new Date(Date.now() - 10 * DAY_MS);
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1, {
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 7 * DAY_MS),
      });

      const found = await find(WORKSPACE_A, "bob@example.com");

      expect(requireInvite(found).id.value).toBe(rowId(1));
    });

    it("ignores an accepted invite", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1, {
        acceptedAt: new Date(),
      });

      expect(await find(WORKSPACE_A, "bob@example.com")).toBeNull();
    });

    it("does not find another workspace's invite under this workspace's context", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_B, "bob@example.com", 1);

      expect(await find(WORKSPACE_B, "bob@example.com")).toBeNull();
      expect(await find(WORKSPACE_A, "bob@example.com")).toBeNull();
    });
  });

  describe("findByIdForUpdate", () => {
    it("returns null for another workspace's invite under this workspace's context", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_B, "bob@example.com", 1);

      const found = await inWorkspace(WORKSPACE_A, (r) =>
        r.findByIdForUpdate(WorkspaceId.create(WORKSPACE_B), InviteId.create(rowId(1))),
      );

      expect(found).toBeNull();
    });

    it("blocks a second locked read of the same invite until the first transaction ends", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);
      const locked = newGate();
      const release = newGate();
      const workspaceId = WorkspaceId.create(WORKSPACE_A);
      const inviteId = InviteId.create(rowId(1));

      const first = inWorkspace(WORKSPACE_A, async (r) => {
        await r.findByIdForUpdate(workspaceId, inviteId);
        locked.open();
        await release.opened;
      });
      await locked.opened;
      let secondDone = false;
      const second = inWorkspace(WORKSPACE_A, (r) =>
        r.findByIdForUpdate(workspaceId, inviteId),
      ).then((found) => {
        secondDone = true;
        return found;
      });
      await pause(300);

      expect(secondDone).toBe(false);
      release.open();
      await first;
      expect(requireInvite(await second).id.value).toBe(rowId(1));
    });

    it("fails with a plain Error, not a DomainError, when a stored row breaks a domain rule", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1, { createdBy: null });

      const error = await rejectionOf(
        inWorkspace(WORKSPACE_A, (r) =>
          r.findByIdForUpdate(WorkspaceId.create(WORKSPACE_A), InviteId.create(rowId(1))),
        ),
      );

      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(DomainError);
    });
  });

  describe("findByHashForUpdate", () => {
    const hash = (fill: number): TokenHash => TokenHash.create(hashBytes(fill));

    it("returns the invite with the hash set in the context", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);

      const found = await withToken(USER_B, 1, (tx) =>
        new PrismaInviteRepository(tx).findByHashForUpdate(hash(1)),
      );

      expect(requireInvite(found).id.value).toBe(rowId(1));
    });

    it("returns an invite that was already accepted", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1, {
        acceptedAt: new Date(),
      });

      const found = await withToken(USER_B, 1, (tx) =>
        new PrismaInviteRepository(tx).findByHashForUpdate(hash(1)),
      );

      expect(requireInvite(found).isAccepted()).toBe(true);
    });

    it("returns null for a hash other than the one in the context, though that invite exists", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);
      await seedInvite(admin, rowId(2), WORKSPACE_A, "carol@example.com", 2);

      const found = await withToken(USER_B, 1, (tx) =>
        new PrismaInviteRepository(tx).findByHashForUpdate(hash(2)),
      );

      expect(found).toBeNull();
    });
  });

  describe("findByHash", () => {
    const hash = (fill: number): TokenHash => TokenHash.create(hashBytes(fill));

    it("findByHash finds an accepted invite too, without a lock, and only the one whose hash is set", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1, {
        acceptedAt: new Date(),
      });
      await seedInvite(admin, rowId(2), WORKSPACE_A, "carol@example.com", 2);
      const locked = newGate();
      const release = newGate();

      const holder = withToken(USER_C, 2, async (tx) => {
        await new PrismaInviteRepository(tx).findByHashForUpdate(hash(2));
        locked.open();
        await release.opened;
      });
      await locked.opened;
      const whileLocked = await withToken(USER_C, 2, (tx) =>
        new PrismaInviteRepository(tx).findByHash(hash(2)),
      );
      release.open();
      await holder;
      const accepted = await withToken(USER_B, 1, (tx) =>
        new PrismaInviteRepository(tx).findByHash(hash(1)),
      );
      const otherHash = await withToken(USER_B, 1, (tx) =>
        new PrismaInviteRepository(tx).findByHash(hash(2)),
      );

      expect(requireInvite(accepted).isAccepted()).toBe(true);
      expect(requireInvite(whileLocked).id.value).toBe(rowId(2));
      expect(otherHash).toBeNull();
    });
  });

  describe("save", () => {
    it("writes accepted_at and accepted_by after the membership is added, and changes nothing else", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);
      const before = await readStored(admin, rowId(1));
      const now = new Date();

      await withToken(USER_B, 1, async (tx) => {
        const invites = new PrismaInviteRepository(tx);
        const invite = requireInvite(
          await invites.findByHashForUpdate(TokenHash.create(hashBytes(1))),
        );
        invite.accept({
          userId: UserId.create(USER_B),
          userEmail: EmailAddress.create("bob@example.com"),
          now,
        });
        await new PrismaMembershipRepository(tx).add(
          Membership.fromInvite({
            id: MembershipId.create(rowId(50)),
            invite,
            userId: UserId.create(USER_B),
            now,
          }),
        );
        await invites.save(invite);
      });

      const after = await readStored(admin, rowId(1));
      expect(after?.acceptedBy).toBe(USER_B);
      expect(after?.acceptedAt?.getTime()).toBe(now.getTime());
      expect({ ...after, acceptedAt: null, acceptedBy: null }).toEqual({
        ...before,
        acceptedAt: null,
        acceptedBy: null,
      });
    });
  });

  describe("two accepts of one invite at once", () => {
    async function acceptLikeUseCase(
      tx: TransactionClient,
      membershipId: string,
      afterLock: () => Promise<void>,
    ): Promise<void> {
      const invites = new PrismaInviteRepository(tx);
      const now = new Date();
      const invite = await invites.findByHashForUpdate(TokenHash.create(hashBytes(1)));
      if (invite === null) {
        throw new DomainError("VF_TOKEN_INVALID", "This invite link is not valid.");
      }
      await afterLock();
      invite.accept({
        userId: UserId.create(USER_B),
        userEmail: EmailAddress.create("bob@example.com"),
        now,
      });
      await new PrismaMembershipRepository(tx).add(
        Membership.fromInvite({
          id: MembershipId.create(membershipId),
          invite,
          userId: UserId.create(USER_B),
          now,
        }),
      );
      await invites.save(invite);
    }

    it("lets exactly one through, refuses the other with VF_TOKEN_INVALID, and creates one membership", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);
      const locked = newGate();
      const release = newGate();

      const first = rejectionOrNull(
        withToken(USER_B, 1, (tx) =>
          acceptLikeUseCase(tx, rowId(50), async () => {
            locked.open();
            await release.opened;
          }),
        ),
      );
      await locked.opened;
      const second = rejectionOrNull(
        withToken(USER_B, 1, (tx) => acceptLikeUseCase(tx, rowId(51), () => Promise.resolve())),
      );
      await pause(200);
      release.open();

      const outcomes = await Promise.all([first, second]);

      const failures = outcomes.filter((outcome) => outcome !== null);
      expect(failures).toHaveLength(1);
      expect(failures[0]).toBeInstanceOf(DomainError);
      expect((failures[0] as DomainError).code).toBe("VF_TOKEN_INVALID");
      const memberships = await admin.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM memberships
        WHERE workspace_id = ${WORKSPACE_A}::uuid AND user_id = ${USER_B}::uuid`;
      expect(memberships[0]?.n).toBe(1n);
    });
  });

  describe("listOpen", () => {
    beforeEach(async () => {
      const longAgo = new Date(Date.now() - 10 * DAY_MS);
      await seedInvite(admin, rowId(301), WORKSPACE_A, "one@example.com", 11);
      await seedInvite(admin, rowId(302), WORKSPACE_A, "two@example.com", 12, {
        createdAt: longAgo,
        expiresAt: new Date(longAgo.getTime() + 7 * DAY_MS),
      });
      await seedInvite(admin, rowId(303), WORKSPACE_A, "three@example.com", 13, {
        acceptedAt: new Date(),
      });
      await seedInvite(admin, rowId(304), WORKSPACE_A, "four@example.com", 14);
      await seedInvite(admin, rowId(305), WORKSPACE_B, "five@example.com", 15);
    });

    const list = (page: number, limit: number): Promise<{ ids: string[]; totalItems: number }> =>
      inWorkspace(WORKSPACE_A, async (r) => {
        const found = await r.listOpen(
          WorkspaceId.create(WORKSPACE_A),
          Pagination.create(page, limit),
        );
        return { ids: found.items.map((invite) => invite.id.value), totalItems: found.totalItems };
      });

    it("returns the unaccepted invites of the workspace, expired included, ordered by id", async () => {
      expect(await list(1, 50)).toEqual({
        ids: [rowId(301), rowId(302), rowId(304)],
        totalItems: 3,
      });
    });

    it("respects page and limit, and counts every open invite on each page", async () => {
      expect(await list(1, 2)).toEqual({ ids: [rowId(301), rowId(302)], totalItems: 3 });
      expect(await list(2, 2)).toEqual({ ids: [rowId(304)], totalItems: 3 });
      expect(await list(3, 2)).toEqual({ ids: [], totalItems: 3 });
    });

    it("returns nothing of another workspace", async () => {
      const found = await inWorkspace(WORKSPACE_A, (r) =>
        r.listOpen(WorkspaceId.create(WORKSPACE_B), Pagination.create(1, 50)),
      );

      expect(found).toEqual({ items: [], totalItems: 0 });
    });
  });

  describe("remove", () => {
    it("deletes the invite", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_A, "bob@example.com", 1);

      await inWorkspace(WORKSPACE_A, async (r) => {
        const invite = requireInvite(
          await r.findByIdForUpdate(WorkspaceId.create(WORKSPACE_A), InviteId.create(rowId(1))),
        );
        await r.remove(invite);
      });

      expect(await readStored(admin, rowId(1))).toBeNull();
    });

    it("does not delete another workspace's invite under this workspace's context", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_B, "bob@example.com", 1);
      const foreign = Invite.restore({
        id: InviteId.create(rowId(1)),
        workspaceId: WorkspaceId.create(WORKSPACE_B),
        email: EmailAddress.create("bob@example.com"),
        role: InviteRole.create("viewer"),
        tokenHash: TokenHash.create(hashBytes(1)),
        createdBy: UserId.create(USER_A),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 3 * DAY_MS),
        acceptedAt: null,
        acceptedBy: null,
      });

      await inWorkspace(WORKSPACE_A, (r) => r.remove(foreign));

      expect(await readStored(admin, rowId(1))).not.toBeNull();
    });
  });

  describe("removeOpenCreatedBy", () => {
    it("deletes only this creator's unaccepted invites in this workspace, expired included, and returns their ids", async () => {
      const past = new Date(Date.now() - 10 * DAY_MS);
      await seedInvite(admin, rowId(1), WORKSPACE_A, "one@example.com", 1, { createdBy: USER_B });
      await seedInvite(admin, rowId(2), WORKSPACE_A, "two@example.com", 2, {
        createdBy: USER_B,
        createdAt: past,
        expiresAt: new Date(past.getTime() + DAY_MS),
      });
      await seedInvite(admin, rowId(3), WORKSPACE_A, "three@example.com", 3, {
        createdBy: USER_B,
        acceptedAt: new Date(),
      });
      await seedInvite(admin, rowId(4), WORKSPACE_A, "four@example.com", 4, { createdBy: USER_A });
      await seedInvite(admin, rowId(5), WORKSPACE_B, "five@example.com", 5, { createdBy: USER_B });

      const removed = await inWorkspace(WORKSPACE_A, (r) =>
        r.removeOpenCreatedBy(WorkspaceId.create(WORKSPACE_A), UserId.create(USER_B)),
      );

      expect(removed.map((id) => id.value).sort()).toEqual([rowId(1), rowId(2)]);
      expect(await readStored(admin, rowId(1))).toBeNull();
      expect(await readStored(admin, rowId(2))).toBeNull();
      expect(await readStored(admin, rowId(3))).not.toBeNull();
      expect(await readStored(admin, rowId(4))).not.toBeNull();
      expect(await readStored(admin, rowId(5))).not.toBeNull();
    });

    it("deletes nothing of another workspace when called with its id under this workspace's context", async () => {
      await seedInvite(admin, rowId(1), WORKSPACE_B, "one@example.com", 1, { createdBy: USER_B });

      const removed = await inWorkspace(WORKSPACE_A, (r) =>
        r.removeOpenCreatedBy(WorkspaceId.create(WORKSPACE_B), UserId.create(USER_B)),
      );

      expect(removed).toEqual([]);
      expect(await readStored(admin, rowId(1))).not.toBeNull();
    });
  });
});
