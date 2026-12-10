import { DomainError } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { Workspace } from "../../../../src/modules/workspaces/domain/entities/workspace.entity.ts";
import { TimeZone } from "../../../../src/modules/workspaces/domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../src/modules/workspaces/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../../src/modules/workspaces/domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../../src/modules/workspaces/domain/value-objects/workspace-slug.value-object.ts";
import { PrismaWorkspaceRepository } from "../../../../src/modules/workspaces/infrastructure/prisma/repositories/prisma-workspace.repository.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withUser,
  withWorkspace,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";

const USER_A = "0190a1b2-0000-7000-8000-00000000000a";
const USER_B = "0190a1b2-0000-7000-8000-00000000000b";
const WORKSPACE_A = "0190a1b2-0000-7000-8000-0000000000aa";
const WORKSPACE_B = "0190a1b2-0000-7000-8000-0000000000bb";
const WORKSPACE_A2 = "0190a1b2-0000-7000-8000-0000000000a2";
const WORKSPACE_A_ORPHAN = "0190a1b2-0000-7000-8000-0000000000a3";
const WORKSPACE_NEW = "0190a1b2-0000-7000-8000-0000000000cc";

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
  createdBy: string | null,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO workspaces (id, slug, name, status, created_by, updated_at)
    VALUES (${id}::uuid, ${slug}, 'Seeded Workspace', 'active', ${createdBy}::uuid, now())`;
}

function seedMembership(
  admin: PrismaClient,
  id: string,
  workspaceId: string,
  userId: string,
  role: string,
): Promise<number> {
  return admin.$executeRaw`
    INSERT INTO memberships (id, workspace_id, user_id, role, updated_at)
    VALUES (${id}::uuid, ${workspaceId}::uuid, ${userId}::uuid, ${role}, now())`;
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function requireWorkspace(workspace: Workspace | null): Workspace {
  if (workspace === null) {
    throw new Error("expected the workspace to exist");
  }
  return workspace;
}

function buildWorkspace(id: string, slug: string, createdBy: string, now: Date): Workspace {
  return Workspace.create({
    id: WorkspaceId.create(id),
    slug: WorkspaceSlug.create(slug),
    name: WorkspaceName.create("Acme Security"),
    timeZone: TimeZone.create("Europe/Berlin"),
    createdBy: UserId.create(createdBy),
    now,
  });
}

describe("PrismaWorkspaceRepository", () => {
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
    await seedWorkspace(admin, WORKSPACE_A, "workspace-a", USER_A);
    await seedWorkspace(admin, WORKSPACE_B, "workspace-b", USER_B);
    await seedMembership(admin, rowId(1), WORKSPACE_A, USER_A, "owner");
    await seedMembership(admin, rowId(2), WORKSPACE_B, USER_B, "owner");
  });

  function inWorkspace<T>(
    workspaceId: string,
    userId: string,
    work: (repository: PrismaWorkspaceRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId, userId }, (tx) =>
      work(new PrismaWorkspaceRepository(tx)),
    );
  }

  it("add then findById returns every field", async () => {
    const created = buildWorkspace(WORKSPACE_NEW, "acme-security", USER_A, new Date());

    await inWorkspace(WORKSPACE_NEW, USER_A, (repository) => repository.add(created));

    const loaded = requireWorkspace(
      await withWorkspace(app, { workspaceId: WORKSPACE_NEW, userId: USER_A }, (tx) =>
        new PrismaWorkspaceRepository(tx).findById(created.id),
      ),
    );
    expect(loaded.id.value).toBe(WORKSPACE_NEW);
    expect(loaded.slug.value).toBe("acme-security");
    expect(loaded.name.value).toBe("Acme Security");
    expect(loaded.timeZone.value).toBe("Europe/Berlin");
    expect(loaded.status).toBe("active");
    expect(loaded.failModeWriteTools).toBe("closed");
    expect(loaded.failModeReadTools).toBe("open");
    expect(loaded.auditRetentionClass).toBe("1y");
    expect(loaded.dailyBudgetMicros).toBeNull();
    expect(loaded.restoreLlmReplies).toBe(true);
    expect(loaded.configVersion).toBe(0);
    expect(loaded.createdBy.value).toBe(USER_A);
    expect(loaded.archivedAt).toBeNull();
    expect(loaded.version).toBe(1);
    expect(Math.abs(loaded.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("add with a slug another workspace already has rejects with VF_CONFLICT and no cause", async () => {
    // Workspace B is hidden from user A by row-level security; only the unique index sees it.
    const duplicate = buildWorkspace(WORKSPACE_NEW, "workspace-b", USER_A, new Date());

    const error = await rejectionOf(inWorkspace(WORKSPACE_NEW, USER_A, (r) => r.add(duplicate)));

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe("VF_CONFLICT");
    expect((error as DomainError).cause).toBeUndefined();
    const rows = await admin.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM workspaces`;
    expect(rows[0]?.n).toBe(2n);
  });

  it("findById of another workspace under this workspace's context returns null", async () => {
    const found = await inWorkspace(WORKSPACE_A, USER_A, (repository) =>
      repository.findById(WorkspaceId.create(WORKSPACE_B)),
    );

    expect(found).toBeNull();
  });

  it("findById returns a workspace the user is a member of under withUser", async () => {
    const found = await withUser(app, USER_A, (tx) =>
      new PrismaWorkspaceRepository(tx).findById(WorkspaceId.create(WORKSPACE_A)),
    );

    expect(requireWorkspace(found).slug.value).toBe("workspace-a");
  });

  it("findById returns null for a workspace the user is not a member of under withUser", async () => {
    const found = await withUser(app, USER_A, (tx) =>
      new PrismaWorkspaceRepository(tx).findById(WorkspaceId.create(WORKSPACE_B)),
    );

    expect(found).toBeNull();
  });

  it("lockById returns the workspace", async () => {
    const found = await inWorkspace(WORKSPACE_A, USER_A, (repository) =>
      repository.lockById(WorkspaceId.create(WORKSPACE_A)),
    );

    expect(requireWorkspace(found).id.value).toBe(WORKSPACE_A);
  });

  it("lockById of another workspace under this workspace's context returns null", async () => {
    const found = await inWorkspace(WORKSPACE_A, USER_A, (repository) =>
      repository.lockById(WorkspaceId.create(WORKSPACE_B)),
    );

    expect(found).toBeNull();
  });

  it("lockById blocks a second transaction's lockById until the first one commits", async () => {
    const events: string[] = [];
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      markLocked = resolve;
    });
    const id = WorkspaceId.create(WORKSPACE_A);

    const first = inWorkspace(WORKSPACE_A, USER_A, async (repository) => {
      await repository.lockById(id);
      markLocked();
      await released;
      events.push("first-transaction-ends");
    });

    try {
      await locked;
      const second = inWorkspace(WORKSPACE_A, USER_A, async (repository) => {
        const workspace = await repository.lockById(id);
        events.push("second-lock-returns");
        return workspace;
      });

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(events).toEqual([]);

      release();
      const secondWorkspace = await second;
      await first;

      expect(events).toEqual(["first-transaction-ends", "second-lock-returns"]);
      expect(secondWorkspace?.id.value).toBe(WORKSPACE_A);
    } finally {
      release();
      await first;
    }
  });

  // Review fix: the count used to run under row-level security, which hides a workspace the
  // creator has left, so create, hand over ownership, leave and repeat passed the cap (Q11).
  it("countCreatedBy counts every workspace this user created, even one they have left, and not another user's", async () => {
    await seedWorkspace(admin, WORKSPACE_A2, "workspace-a-two", USER_A);
    await seedMembership(admin, rowId(3), WORKSPACE_A2, USER_A, "owner");
    // Created by A, but A no longer has an owner membership in it.
    await seedWorkspace(admin, WORKSPACE_A_ORPHAN, "workspace-a-orphan", USER_A);
    await seedMembership(admin, rowId(4), WORKSPACE_A_ORPHAN, USER_B, "owner");

    const countA = await withUser(app, USER_A, (tx) =>
      new PrismaWorkspaceRepository(tx).countCreatedBy(UserId.create(USER_A)),
    );
    const countB = await withUser(app, USER_B, (tx) =>
      new PrismaWorkspaceRepository(tx).countCreatedBy(UserId.create(USER_B)),
    );

    expect(countA).toBe(3);
    expect(countB).toBe(1);
  });

  it("countCreatedBy raises, instead of returning 0, for a user other than the one in context", async () => {
    await expect(
      withUser(app, USER_B, (tx) =>
        new PrismaWorkspaceRepository(tx).countCreatedBy(UserId.create(USER_A)),
      ),
    ).rejects.toThrow();
  });

  // Review fix: without a lock, parallel creates by one user each counted before any committed.
  it("countCreatedBy blocks a second count for the same user until the first transaction ends", async () => {
    const events: string[] = [];
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markCounted: () => void = () => undefined;
    const counted = new Promise<void>((resolve) => {
      markCounted = resolve;
    });
    const userA = UserId.create(USER_A);

    const first = withUser(app, USER_A, async (tx) => {
      await new PrismaWorkspaceRepository(tx).countCreatedBy(userA);
      markCounted();
      await released;
      events.push("first-transaction-ends");
    });

    try {
      await counted;
      const second = withUser(app, USER_A, async (tx) => {
        const count = await new PrismaWorkspaceRepository(tx).countCreatedBy(userA);
        events.push("second-count-returns");
        return count;
      });

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(events).toEqual([]);

      release();
      await second;
      await first;

      expect(events).toEqual(["first-transaction-ends", "second-count-returns"]);
    } finally {
      release();
      await first;
    }
  });

  it("findById rejects with a plain Error when the stored row has no creator", async () => {
    await admin.$executeRaw`UPDATE workspaces SET created_by = NULL WHERE id = ${WORKSPACE_A}::uuid`;

    const error = await rejectionOf(
      inWorkspace(WORKSPACE_A, USER_A, (repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A)),
      ),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(DomainError);
  });

  it("findById rejects with a plain Error when config_version does not fit a JavaScript number", async () => {
    await admin.$executeRaw`
      UPDATE workspaces SET config_version = 9007199254740993 WHERE id = ${WORKSPACE_A}::uuid`;

    const error = await rejectionOf(
      inWorkspace(WORKSPACE_A, USER_A, (repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A)),
      ),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(DomainError);
  });
});
