import { Pagination } from "../../../../src/modules/workspaces/domain/value-objects/pagination.value-object.ts";
import { DomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { Membership } from "../../../../src/modules/workspaces/domain/entities/membership.entity.ts";
import { Workspace } from "../../../../src/modules/workspaces/domain/entities/workspace.entity.ts";
import { OwnershipRules } from "../../../../src/modules/workspaces/domain/services/ownership-rules.ts";
import { MembershipId } from "../../../../src/modules/workspaces/domain/value-objects/membership-id.value-object.ts";
import { Role } from "../../../../src/modules/workspaces/domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../../src/modules/workspaces/domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../../src/modules/workspaces/domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../../src/modules/workspaces/domain/value-objects/workspace-slug.value-object.ts";
import { PrismaMembershipRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-membership.repository.ts";
import { PrismaWorkspaceRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-workspace.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withUser,
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const USER_C = "0190a1b2-0000-7000-8000-00000000000c";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const WORKSPACE_NEW = "0190a1b2-0000-7000-8000-0000000000cc";

const MEMBERSHIP_A_OWNER = rowId(1);
const MEMBERSHIP_A_VIEWER = rowId(2);
const MEMBERSHIP_B_OWNER = rowId(3);

const SEEDED_AT = new Date("2026-12-01T08:09:10.789Z");
const LATER = new Date("2026-12-08T10:00:00.456Z");

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function rowId(n: number): string {
  return `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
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
  status = "active",
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Seeded Workspace', ${status}, ${createdBy}::uuid, now())`;
}

function seedMembership(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  userId: string,
  role: string,
  invitedBy: string | null = null,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, invited_by, created_at, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role}, ${invitedBy}::uuid,
            ${SEEDED_AT}::timestamptz, ${SEEDED_AT}::timestamptz)`;
}

interface StoredMembership {
  role: string;
  version: number;
  updatedAt: Date;
}

async function readStored(admin: PrismaClient, id: string): Promise<StoredMembership> {
  const rows = await admin.$queryRaw<StoredMembership[]>`
    SELECT role, version, updated_at AS "updatedAt" FROM memberships WHERE id = ${id}::uuid`;
  const row = rows[0];
  if (row === undefined) {
    throw new Error(`test setup: no membership ${id}`);
  }
  return row;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function requireMembership(membership: Membership | null): Membership {
  if (membership === null) {
    throw new Error("expected the membership to exist");
  }
  return membership;
}

function requireWorkspace(workspace: Workspace | null): Workspace {
  if (workspace === null) {
    throw new Error("expected the workspace to exist");
  }
  return workspace;
}

describe("PrismaMembershipRepository", () => {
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
    await seedMembership(admin, MEMBERSHIP_A_OWNER, WORKSPACE_A, USER_A, "owner");
    await seedMembership(admin, MEMBERSHIP_A_VIEWER, WORKSPACE_A, USER_C, "viewer", USER_A);
    await seedMembership(admin, MEMBERSHIP_B_OWNER, WORKSPACE_B, USER_B, "owner");
  });

  function inWorkspace<T>(
    workspaceId: string,
    userId: string,
    work: (repository: PrismaMembershipRepository, tx: TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId, userId }, (tx) =>
      work(new PrismaMembershipRepository(tx), tx),
    );
  }

  function asUser<T>(
    userId: string,
    work: (repository: PrismaMembershipRepository) => Promise<T>,
  ): Promise<T> {
    return withUser(app, userId, (tx) => work(new PrismaMembershipRepository(tx)));
  }

  describe("findRole", () => {
    it("returns owner for the owner of an active workspace", async () => {
      const role = await asUser(USER_A, (r) => r.findRole(WORKSPACE_A, UserId.create(USER_A)));

      expect(role?.value).toBe("owner");
    });

    it("returns null when the workspace is suspended", async () => {
      await admin.$executeRaw`UPDATE workspaces SET status = 'suspended' WHERE id = ${WORKSPACE_A}::uuid`;

      const role = await asUser(USER_A, (r) => r.findRole(WORKSPACE_A, UserId.create(USER_A)));

      expect(role).toBeNull();
    });

    it("returns null when the workspace is archived", async () => {
      await admin.$executeRaw`UPDATE workspaces SET status = 'archived' WHERE id = ${WORKSPACE_A}::uuid`;

      const role = await asUser(USER_A, (r) => r.findRole(WORKSPACE_A, UserId.create(USER_A)));

      expect(role).toBeNull();
    });

    it("returns null when the user is not a member", async () => {
      const role = await asUser(USER_B, (r) => r.findRole(WORKSPACE_A, UserId.create(USER_B)));

      expect(role).toBeNull();
    });

    it("returns null for a malformed workspace id, without a database error", async () => {
      const role = await asUser(USER_A, (r) => r.findRole("not-a-uuid", UserId.create(USER_A)));

      expect(role).toBeNull();
    });
  });

  describe("listForUser", () => {
    const W1 = rowId(201);
    const W2 = rowId(202);
    const W3 = rowId(203);
    const W4 = rowId(204);
    const W5 = rowId(205);

    beforeEach(async () => {
      await seedWorkspace(admin, W1, "list-one", USER_A);
      await seedWorkspace(admin, W2, "list-two", USER_A);
      await seedWorkspace(admin, W3, "list-three", USER_A, "suspended");
      await seedWorkspace(admin, W4, "list-four", USER_A, "archived");
      await seedWorkspace(admin, W5, "list-five", USER_A);
      await seedMembership(admin, rowId(211), W5, USER_A, "viewer");
      await seedMembership(admin, rowId(212), W2, USER_A, "admin");
      await seedMembership(admin, rowId(213), W1, USER_A, "approver");
      await seedMembership(admin, rowId(214), W3, USER_A, "owner");
      await seedMembership(admin, rowId(215), W4, USER_A, "owner");
      await seedMembership(admin, rowId(216), W1, USER_B, "viewer");
    });

    it("returns only active workspaces, ordered by workspace id, each with the role", async () => {
      const { items, totalItems } = await asUser(USER_A, (r) =>
        r.listForUser(UserId.create(USER_A), Pagination.create(1, 50)),
      );

      expect(totalItems).toBe(4);

      expect(items.map((item) => item.workspace.id.value)).toEqual([WORKSPACE_A, W1, W2, W5]);
      expect(items.map((item) => item.role.value)).toEqual([
        "owner",
        "approver",
        "admin",
        "viewer",
      ]);
      expect(items[1]?.workspace.slug.value).toBe("list-one");
    });

    it("respects page and limit, and counts every active workspace on each page", async () => {
      const firstPage = await asUser(USER_A, (r) =>
        r.listForUser(UserId.create(USER_A), Pagination.create(1, 2)),
      );
      const secondPage = await asUser(USER_A, (r) =>
        r.listForUser(UserId.create(USER_A), Pagination.create(2, 2)),
      );
      const pastTheEnd = await asUser(USER_A, (r) =>
        r.listForUser(UserId.create(USER_A), Pagination.create(3, 2)),
      );

      expect(firstPage.items.map((item) => item.workspace.id.value)).toEqual([WORKSPACE_A, W1]);
      expect(secondPage.items.map((item) => item.workspace.id.value)).toEqual([W2, W5]);
      expect(pastTheEnd.items).toEqual([]);
      expect([firstPage.totalItems, secondPage.totalItems, pastTheEnd.totalItems]).toEqual([
        4, 4, 4,
      ]);
    });

    it("does not list another user's memberships", async () => {
      const { items, totalItems } = await asUser(USER_B, (r) =>
        r.listForUser(UserId.create(USER_B), Pagination.create(1, 50)),
      );

      // Security: the count is scoped like the rows, so it never reveals another user's total.
      expect(totalItems).toBe(2);

      expect(items.map((item) => item.workspace.id.value)).toEqual([WORKSPACE_B, W1]);
      expect(items.map((item) => item.role.value)).toEqual(["owner", "viewer"]);
    });
  });

  describe("findById and findByUser", () => {
    it("findById returns every field of the membership", async () => {
      const found = requireMembership(
        await inWorkspace(WORKSPACE_A, USER_A, (r) =>
          r.findById(WorkspaceId.create(WORKSPACE_A), MembershipId.create(MEMBERSHIP_A_VIEWER)),
        ),
      );

      expect(found.id.value).toBe(MEMBERSHIP_A_VIEWER);
      expect(found.workspaceId.value).toBe(WORKSPACE_A);
      expect(found.userId.value).toBe(USER_C);
      expect(found.role.value).toBe("viewer");
      expect(found.invitedBy?.value).toBe(USER_A);
      expect(found.createdAt.getTime()).toBe(SEEDED_AT.getTime());
      expect(found.updatedAt.getTime()).toBe(SEEDED_AT.getTime());
      expect(found.version).toBe(1);
    });

    it("findByUser returns the user's membership", async () => {
      const found = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.findByUser(WorkspaceId.create(WORKSPACE_A), UserId.create(USER_C)),
      );

      expect(requireMembership(found).id.value).toBe(MEMBERSHIP_A_VIEWER);
    });

    it("findByUser returns null when the user is not a member", async () => {
      const found = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.findByUser(WorkspaceId.create(WORKSPACE_A), UserId.create(USER_B)),
      );

      expect(found).toBeNull();
    });

    it("findById of workspace B's membership under workspace A's context returns null", async () => {
      const found = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.findById(WorkspaceId.create(WORKSPACE_B), MembershipId.create(MEMBERSHIP_B_OWNER)),
      );

      expect(found).toBeNull();
    });

    it("findByUser in workspace B under workspace A's context returns null", async () => {
      const found = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.findByUser(WorkspaceId.create(WORKSPACE_B), UserId.create(USER_B)),
      );

      expect(found).toBeNull();
    });
  });

  describe("countOwners", () => {
    it("counts the owners of that workspace only", async () => {
      await seedMembership(admin, rowId(20), WORKSPACE_A, USER_B, "owner");

      const countA = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.countOwners(WorkspaceId.create(WORKSPACE_A)),
      );
      const countB = await inWorkspace(WORKSPACE_B, USER_B, (r) =>
        r.countOwners(WorkspaceId.create(WORKSPACE_B)),
      );

      expect(countA).toBe(2);
      expect(countB).toBe(1);
    });

    it("does not count owners of another workspace under this workspace's context", async () => {
      const count = await inWorkspace(WORKSPACE_A, USER_A, (r) =>
        r.countOwners(WorkspaceId.create(WORKSPACE_B)),
      );

      expect(count).toBe(0);
    });
  });

  describe("add", () => {
    it("inserts the creator's owner membership of a new workspace, and findById reads it back", async () => {
      const now = new Date();
      const workspace = Workspace.create({
        id: WorkspaceId.create(WORKSPACE_NEW),
        slug: WorkspaceSlug.create("brand-new"),
        name: WorkspaceName.create("Brand New"),
        timeZone: TimeZone.create("UTC"),
        createdBy: UserId.create(USER_C),
        now,
      });
      const owner = Membership.grantOwner({
        id: MembershipId.create(rowId(30)),
        workspaceId: workspace.id,
        userId: UserId.create(USER_C),
        now,
      });

      await withWorkspace(app, { workspaceId: WORKSPACE_NEW, userId: USER_C }, async (tx) => {
        await new PrismaWorkspaceRepository(tx).add(workspace);
        await new PrismaMembershipRepository(tx).add(owner);
      });

      const loaded = requireMembership(
        await inWorkspace(WORKSPACE_NEW, USER_C, (r) =>
          r.findById(workspace.id, MembershipId.create(rowId(30))),
        ),
      );
      expect(loaded.id.value).toBe(rowId(30));
      expect(loaded.workspaceId.value).toBe(WORKSPACE_NEW);
      expect(loaded.userId.value).toBe(USER_C);
      expect(loaded.role.value).toBe("owner");
      expect(loaded.invitedBy).toBeNull();
      expect(loaded.version).toBe(1);
      expect(Math.abs(loaded.createdAt.getTime() - now.getTime())).toBeLessThan(60_000);
      expect(Math.abs(loaded.updatedAt.getTime() - now.getTime())).toBeLessThan(60_000);
    });
  });

  describe("save", () => {
    async function load(membershipId: string): Promise<Membership> {
      return requireMembership(
        await inWorkspace(WORKSPACE_A, USER_A, (r) =>
          r.findById(WorkspaceId.create(WORKSPACE_A), MembershipId.create(membershipId)),
        ),
      );
    }

    it("writes the role and updatedAt, returns version + 1 and stores it", async () => {
      const membership = await load(MEMBERSHIP_A_VIEWER);
      membership.changeRole(Role.create("admin"), LATER);

      const newVersion = await inWorkspace(WORKSPACE_A, USER_A, (r) => r.save(membership));

      const stored = await readStored(admin, MEMBERSHIP_A_VIEWER);
      expect(newVersion).toBe(2);
      expect(stored.role).toBe("admin");
      expect(stored.version).toBe(2);
      expect(stored.updatedAt.getTime()).toBe(LATER.getTime());
    });

    it("rejects a stale version with VF_VERSION_CONFLICT and changes nothing", async () => {
      const first = await load(MEMBERSHIP_A_VIEWER);
      const stale = await load(MEMBERSHIP_A_VIEWER);
      first.changeRole(Role.create("admin"), LATER);
      await inWorkspace(WORKSPACE_A, USER_A, (r) => r.save(first));
      stale.changeRole(Role.create("approver"), new Date(LATER.getTime() + 1000));

      const error = await rejectionOf(inWorkspace(WORKSPACE_A, USER_A, (r) => r.save(stale)));

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_VERSION_CONFLICT");
      const stored = await readStored(admin, MEMBERSHIP_A_VIEWER);
      expect(stored.role).toBe("admin");
      expect(stored.version).toBe(2);
      expect(stored.updatedAt.getTime()).toBe(LATER.getTime());
    });

    it("rejects with VF_VERSION_CONFLICT when the row was deleted", async () => {
      const membership = await load(MEMBERSHIP_A_VIEWER);
      await admin.$executeRaw`DELETE FROM memberships WHERE id = ${MEMBERSHIP_A_VIEWER}::uuid`;
      membership.changeRole(Role.create("admin"), LATER);

      const error = await rejectionOf(inWorkspace(WORKSPACE_A, USER_A, (r) => r.save(membership)));

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_VERSION_CONFLICT");
    });

    it("rejects workspace B's membership saved under workspace A's context, and B is unchanged", async () => {
      const foreign = Membership.restore({
        id: MembershipId.create(MEMBERSHIP_B_OWNER),
        workspaceId: WorkspaceId.create(WORKSPACE_B),
        userId: UserId.create(USER_B),
        role: Role.create("owner"),
        invitedBy: null,
        createdAt: SEEDED_AT,
        updatedAt: SEEDED_AT,
        version: 1,
      });
      foreign.changeRole(Role.create("viewer"), LATER);

      const error = await rejectionOf(inWorkspace(WORKSPACE_A, USER_A, (r) => r.save(foreign)));

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("VF_VERSION_CONFLICT");
      const stored = await readStored(admin, MEMBERSHIP_B_OWNER);
      expect(stored.role).toBe("owner");
      expect(stored.version).toBe(1);
    });
  });

  describe("remove", () => {
    it("deletes the row", async () => {
      const membership = requireMembership(
        await inWorkspace(WORKSPACE_A, USER_A, (r) =>
          r.findById(WorkspaceId.create(WORKSPACE_A), MembershipId.create(MEMBERSHIP_A_VIEWER)),
        ),
      );

      await inWorkspace(WORKSPACE_A, USER_A, (r) => r.remove(membership));

      const rows = await admin.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM memberships WHERE id = ${MEMBERSHIP_A_VIEWER}::uuid`;
      expect(rows[0]?.n).toBe(0n);
    });
  });

  describe("two owners leaving at once", () => {
    const OWNER_1 = USER_A;
    const OWNER_2 = USER_B;

    // The same steps as ChangeMemberRole, here for an owner who demotes themselves.
    async function demoteSelfLikeChangeMemberRole(
      tx: TransactionClient,
      actorId: string,
      afterCount: () => Promise<void>,
    ): Promise<void> {
      const workspaceId = WorkspaceId.create(WORKSPACE_A);
      const memberships = new PrismaMembershipRepository(tx);
      requireWorkspace(await new PrismaWorkspaceRepository(tx).lockById(workspaceId));
      const actor = requireMembership(
        await memberships.findByUser(workspaceId, UserId.create(actorId)),
      );
      const ownerCount = await memberships.countOwners(workspaceId);
      // The pause sits between reading the owner count and writing, where a race would happen.
      await afterCount();
      const newRole = Role.create("admin");
      new OwnershipRules().checkRoleChange({
        actorRole: actor.role,
        targetCurrentRole: actor.role,
        newRole,
        ownerCount,
      });
      actor.changeRole(newRole, LATER);
      await memberships.save(actor);
    }

    it("lets exactly one demotion through and keeps one owner (VF_LAST_OWNER for the other)", async () => {
      await admin.$executeRaw`DELETE FROM memberships WHERE id = ${MEMBERSHIP_A_VIEWER}::uuid`;
      await seedMembership(admin, rowId(40), WORKSPACE_A, OWNER_2, "owner");
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let markLocked: () => void = () => undefined;
      const locked = new Promise<void>((resolve) => {
        markLocked = resolve;
      });

      // Security: the second must wait for the workspace lock, then count the owners again.
      const first = rejectionOrNull(
        withWorkspace(app, { workspaceId: WORKSPACE_A, userId: OWNER_1 }, (tx) =>
          demoteSelfLikeChangeMemberRole(tx, OWNER_1, async () => {
            markLocked();
            await released;
          }),
        ),
      );

      await locked;
      const second = rejectionOrNull(
        withWorkspace(app, { workspaceId: WORKSPACE_A, userId: OWNER_2 }, (tx) =>
          demoteSelfLikeChangeMemberRole(tx, OWNER_2, () => Promise.resolve()),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 200));
      release();

      const outcomes = await Promise.all([first, second]);

      const failures = outcomes.filter((outcome) => outcome !== null);
      expect(failures).toHaveLength(1);
      expect(failures[0]).toBeInstanceOf(DomainError);
      expect((failures[0] as DomainError).code).toBe("VF_LAST_OWNER");
      const owners = await admin.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM memberships WHERE workspace_id = ${WORKSPACE_A}::uuid AND role = 'owner'`;
      expect(owners[0]?.n).toBe(1n);
    });
  });
});

// Resolves to null when the work succeeds and to the error when it fails.
async function rejectionOrNull(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  return null;
}
