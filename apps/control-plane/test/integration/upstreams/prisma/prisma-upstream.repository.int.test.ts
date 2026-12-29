import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { PrismaUpstreamRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-upstream.repository.ts";
import { AuthTypes } from "../../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { UpstreamKinds } from "../../../../src/modules/upstreams/domain/enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../../../../src/modules/upstreams/domain/enums/upstream-status.enum.ts";
import { UpstreamSyncFailures } from "../../../../src/modules/upstreams/domain/enums/upstream-sync-failure.enum.ts";
import { UpstreamTransports } from "../../../../src/modules/upstreams/domain/enums/upstream-transport.enum.ts";
import { UpstreamBaseUrl } from "../../../../src/modules/upstreams/domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  withWorkspace,
  type TransactionClient,
} from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  USER_B,
  WORKSPACE_A,
  WORKSPACE_B,
  buildUpstream,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminCredential,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_2 = rowId(102);
const UPSTREAM_3 = rowId(103);
const UPSTREAM_B = rowId(190);
const NO_FILTER = { kind: null };
const FIRST_PAGE = Pagination.create(1, 50);

interface IStoredUpstream {
  baseUrl: string | null;
  transport: string | null;
  status: string;
  authType: string;
  authHeaderName: string | null;
  updatedBy: string;
  archivedAt: Date | null;
  version: number;
  name: string;
  kind: string;
  createdBy: string;
}

describe("PrismaUpstreamRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let app: PrismaClient;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    app = createPrismaClient(requireUrl(urls, "s4_app"), { maxConnections: 4 });
    clients.push(admin, app);
  });

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
  });

  function inWorkspaceA<T>(work: (repository: PrismaUpstreamRepository) => Promise<T>): Promise<T> {
    return inWorkspace(WORKSPACE_A, work);
  }

  function inWorkspace<T>(
    workspaceId: string,
    work: (repository: PrismaUpstreamRepository) => Promise<T>,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId, userId: USER_A }, (tx: TransactionClient) =>
      work(new PrismaUpstreamRepository(tx)),
    );
  }

  async function stored(id: string): Promise<IStoredUpstream> {
    const rows = await admin.$queryRaw<IStoredUpstream[]>`
      SELECT base_url AS "baseUrl", transport, status, auth_type AS "authType",
             auth_header_name AS "authHeaderName", updated_by::text AS "updatedBy",
             archived_at AS "archivedAt", version, name, kind, created_by::text AS "createdBy"
      FROM upstreams WHERE id = ${id}::uuid`;
    const [row] = rows;
    if (row === undefined) {
      throw new Error("expected the upstream row to exist");
    }
    return row;
  }

  describe("insert and findById", () => {
    it("stores an upstream and reads it back with every field", async () => {
      const upstream = buildUpstream({ id: UPSTREAM_1 });

      await inWorkspaceA((repository) => repository.insert(upstream));
      const found = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );

      expect(found?.id.value).toBe(UPSTREAM_1);
      expect(found?.workspaceId.value).toBe(WORKSPACE_A);
      expect(found?.name.value).toBe("github-mcp");
      expect(found?.kind).toBe(UpstreamKinds.MCP_REMOTE);
      expect(found?.provider).toBeNull();
      expect(found?.baseUrl?.value).toBe("https://mcp.example.com/v1");
      expect(found?.transport).toBe(UpstreamTransports.STREAMABLE_HTTP);
      expect(found?.authType).toBe(AuthTypes.NONE);
      expect(found?.authHeaderName).toBeNull();
      expect(found?.status).toBe(UpstreamStatuses.ACTIVE);
      expect(found?.lastSyncedAt).toBeNull();
      expect(found?.createdBy?.value).toBe(USER_A);
      expect(found?.updatedBy?.value).toBe(USER_A);
      expect(found?.createdAt).toEqual(upstream.createdAt);
      expect(found?.archivedAt).toBeNull();
      expect(found?.version).toBe(1);
    });

    it("answers a taken live name with upstreamNameTaken", async () => {
      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_1 })));

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_2 }))),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.CONFLICT);
      expect((error as DomainError).message).toBe("An upstream with this name already exists.");
    });

    it("lets the same name be used again once the first upstream is archived", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp", { archived: true });

      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_2 })));

      expect((await stored(UPSTREAM_2)).name).toBe("github-mcp");
    });

    it("lets two workspaces use the same name", async () => {
      await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "github-mcp");

      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_1 })));

      expect((await stored(UPSTREAM_1)).name).toBe("github-mcp");
    });

    it("refuses to insert an upstream for another workspace than the context", async () => {
      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.insert(buildUpstream({ id: UPSTREAM_1, workspaceId: WORKSPACE_B })),
        ),
      );

      expect(String(error)).toMatch(/row-level security/i);
    });

    it("returns null for an unknown id", async () => {
      const found = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );

      expect(found).toBeNull();
    });

    it("returns an archived upstream", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "old-mcp", { archived: true });

      const found = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );

      expect(found?.isArchived()).toBe(true);
    });

    it("returns null for another workspace's upstream, by id", async () => {
      await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");

      const underA = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_B)),
      );
      const askingForB = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_B), UpstreamId.create(UPSTREAM_B)),
      );

      expect(underA).toBeNull();
      expect(askingForB).toBeNull();
    });
  });

  describe("findForUpdate", () => {
    it("returns the upstream, archived ones too, and null for another workspace's", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "old-mcp", { archived: true });
      await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");

      const [archived, foreign] = await inWorkspaceA(async (repository) => [
        await repository.findForUpdate(
          WorkspaceId.create(WORKSPACE_A),
          UpstreamId.create(UPSTREAM_1),
        ),
        await repository.findForUpdate(
          WorkspaceId.create(WORKSPACE_A),
          UpstreamId.create(UPSTREAM_B),
        ),
      ]);

      expect(archived?.isArchived()).toBe(true);
      expect(foreign).toBeNull();
    });

    it("holds the row lock until the transaction ends", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
      const events: string[] = [];
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const lockTaken = new Promise<void>((resolve) => {
        locked = resolve;
      });

      const holder = inWorkspaceA(async (repository) => {
        await repository.findForUpdate(
          WorkspaceId.create(WORKSPACE_A),
          UpstreamId.create(UPSTREAM_1),
        );
        locked();
        await released;
        events.push("holder commits");
      });
      await lockTaken;
      const waiter = inWorkspaceA(async (repository) => {
        await repository.findForUpdate(
          WorkspaceId.create(WORKSPACE_A),
          UpstreamId.create(UPSTREAM_1),
        );
        events.push("waiter got the lock");
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      events.push("holder releases");
      release();
      await Promise.all([holder, waiter]);

      expect(events).toEqual(["holder releases", "holder commits", "waiter got the lock"]);
    });
  });

  describe("list", () => {
    it("excludes archived upstreams and counts only the live ones", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "live-one");
      await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "gone-one", { archived: true });

      const page = await inWorkspaceA((repository) =>
        repository.list(WorkspaceId.create(WORKSPACE_A), NO_FILTER, FIRST_PAGE),
      );

      expect(page.items.map((item) => item.upstream.id.value)).toEqual([UPSTREAM_1]);
      expect(page.totalItems).toBe(1);
    });

    it("filters by kind and counts only the matching ones", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "remote-one");
      await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "local-one", { kind: "mcp_local" });

      const page = await inWorkspaceA((repository) =>
        repository.list(
          WorkspaceId.create(WORKSPACE_A),
          { kind: UpstreamKinds.MCP_LOCAL },
          FIRST_PAGE,
        ),
      );

      expect(page.items.map((item) => item.upstream.id.value)).toEqual([UPSTREAM_2]);
      expect(page.totalItems).toBe(1);
    });

    it("orders by created_at, then id, and returns the totals with a page slice", async () => {
      await seedAdminUpstream(admin, UPSTREAM_3, WORKSPACE_A, "third", {
        createdAt: "2026-12-21T09:00:00Z",
      });
      await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "second", {
        createdAt: "2026-12-21T09:00:00Z",
      });
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "first", {
        createdAt: "2026-12-20T09:00:00Z",
      });

      const all = await inWorkspaceA((repository) =>
        repository.list(WorkspaceId.create(WORKSPACE_A), NO_FILTER, FIRST_PAGE),
      );
      const secondPage = await inWorkspaceA((repository) =>
        repository.list(WorkspaceId.create(WORKSPACE_A), NO_FILTER, Pagination.create(2, 2)),
      );

      expect(all.items.map((item) => item.upstream.id.value)).toEqual([
        UPSTREAM_1,
        UPSTREAM_2,
        UPSTREAM_3,
      ]);
      expect(secondPage.items.map((item) => item.upstream.id.value)).toEqual([UPSTREAM_3]);
      expect(secondPage.totalItems).toBe(3);
    });

    it("returns the current credential metadata, or null when there is none", async () => {
      await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "with-credential", {
        createdAt: "2026-12-20T09:00:00Z",
      });
      await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "no-credential");
      await seedAdminCredential(admin, {
        id: rowId(201),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 1,
        isCurrent: false,
        hint: "aaaa",
      });
      await seedAdminCredential(admin, {
        id: rowId(202),
        workspaceId: WORKSPACE_A,
        upstreamId: UPSTREAM_1,
        version: 2,
        isCurrent: true,
        hint: "bbbb",
      });

      const page = await inWorkspaceA((repository) =>
        repository.list(WorkspaceId.create(WORKSPACE_A), NO_FILTER, FIRST_PAGE),
      );

      const [withCredential, without] = page.items;
      expect(withCredential?.credential?.version).toBe(2);
      expect(withCredential?.credential?.hint).toBe("bbbb");
      expect(withCredential?.credential?.isCurrent).toBe(true);
      expect(without?.credential).toBeNull();
    });

    it("shows workspace A none of workspace B's upstreams", async () => {
      await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");

      const page = await inWorkspaceA((repository) =>
        repository.list(WorkspaceId.create(WORKSPACE_A), NO_FILTER, FIRST_PAGE),
      );

      expect(page.items).toEqual([]);
      expect(page.totalItems).toBe(0);
    });
  });

  describe("an upstream whose author's user row was deleted (created_by, updated_by NULL)", () => {
    beforeEach(async () => {
      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_1 })));
      await admin.$executeRaw`
        UPDATE upstreams SET created_by = NULL, updated_by = NULL WHERE id = ${UPSTREAM_1}::uuid`;
    });

    it("still reads, locks and archives the upstream, recording the new actor", async () => {
      const found = await inWorkspaceA((repository) =>
        repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );
      const locked = await inWorkspaceA((repository) =>
        repository.findForUpdate(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );
      if (locked === null) {
        throw new Error("expected the upstream");
      }
      locked.archive(new Date("2026-12-22T09:00:00Z"), 0, UserId.create(USER_B));
      await inWorkspaceA((repository) => repository.update(locked));

      expect(found?.createdBy).toBeNull();
      expect(found?.updatedBy).toBeNull();
      const row = await stored(UPSTREAM_1);
      expect(row.archivedAt).not.toBeNull();
      expect(row.updatedBy).toBe(USER_B);
    });
  });

  describe("update", () => {
    it("writes the mutable columns, the bumped version and the archive time", async () => {
      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_1 })));
      const upstream = await inWorkspaceA((repository) =>
        repository.findForUpdate(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
      );
      const changed = upstream ?? buildUpstream({ id: UPSTREAM_1 });
      const later = new Date("2026-12-22T09:00:00Z");
      changed.changeSettings(
        {
          baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v2"),
          status: UpstreamStatuses.DISABLED,
        },
        1,
        UserId.create(USER_B),
        later,
      );

      await inWorkspaceA((repository) => repository.update(changed));

      const row = await stored(UPSTREAM_1);
      expect(row.baseUrl).toBe("https://mcp.example.com/v2");
      expect(row.status).toBe(UpstreamStatuses.DISABLED);
      expect(row.updatedBy).toBe(USER_B);
      expect(row.version).toBe(2);
      expect(row.name).toBe("github-mcp");
      expect(row.kind).toBe(UpstreamKinds.MCP_REMOTE);
      expect(row.createdBy).toBe(USER_A);
    });

    it("writes archived_at when the upstream is archived", async () => {
      await inWorkspaceA((repository) => repository.insert(buildUpstream({ id: UPSTREAM_1 })));
      const upstream = buildUpstream({ id: UPSTREAM_1 });
      upstream.archive(new Date("2026-12-22T09:00:00Z"), 0, UserId.create(USER_A));

      await inWorkspaceA((repository) => repository.update(upstream));

      const row = await stored(UPSTREAM_1);
      expect(row.archivedAt).toEqual(new Date("2026-12-22T09:00:00Z"));
      expect(row.version).toBe(2);
    });
  });

  describe("markSyncResult", () => {
    const SEEDED_AT = new Date("2026-12-21T09:00:00Z");
    const SYNCED_BEFORE = new Date("2026-12-22T09:00:00Z");
    const SYNCED_AT = new Date("2026-12-24T09:00:00Z");
    const SYNCED = { outcome: "synced", syncedAt: SYNCED_AT } as const;
    const FAILED = { outcome: "failed", failure: UpstreamSyncFailures.TIMEOUT } as const;

    interface ISyncState {
      status: string;
      lastSyncedAt: Date | null;
      lastError: string | null;
      version: number;
      updatedBy: string;
    }

    async function seedSynced(
      id: string,
      workspaceId: string,
      status: string,
      lastError: string | null,
    ): Promise<void> {
      await seedAdminUpstream(admin, id, workspaceId, "github-mcp", {
        createdAt: SEEDED_AT.toISOString(),
      });
      await admin.$executeRaw`
        UPDATE upstreams
        SET status = ${status}, last_error = ${lastError},
            last_synced_at = ${SYNCED_BEFORE.toISOString()}::timestamptz
        WHERE id = ${id}::uuid`;
    }

    async function syncState(id: string): Promise<ISyncState | undefined> {
      const rows = await admin.$queryRaw<ISyncState[]>`
        SELECT status, last_synced_at AS "lastSyncedAt", last_error AS "lastError", version,
               updated_by::text AS "updatedBy"
        FROM upstreams WHERE id = ${id}::uuid`;
      return rows[0];
    }

    // Runs as user B, so a write of updated_by would show against the seeded user A.
    function mark(upstreamId: string, result: typeof SYNCED | typeof FAILED): Promise<void> {
      return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_B }, (tx) =>
        new PrismaUpstreamRepository(tx).markSyncResult(
          WorkspaceId.create(WORKSPACE_A),
          UpstreamId.create(upstreamId),
          result,
        ),
      );
    }

    it("sets last_synced_at, clears last_error and makes an unreachable upstream active", async () => {
      await seedSynced(
        UPSTREAM_1,
        WORKSPACE_A,
        UpstreamStatuses.UNREACHABLE,
        UpstreamSyncFailures.TIMEOUT,
      );

      await mark(UPSTREAM_1, SYNCED);

      expect(await syncState(UPSTREAM_1)).toEqual({
        status: UpstreamStatuses.ACTIVE,
        lastSyncedAt: SYNCED_AT,
        lastError: null,
        version: 1,
        updatedBy: USER_A,
      });
    });

    it("records the category and unreachable on a failure, keeping last_synced_at", async () => {
      await seedSynced(UPSTREAM_1, WORKSPACE_A, UpstreamStatuses.ACTIVE, null);

      await mark(UPSTREAM_1, FAILED);

      expect(await syncState(UPSTREAM_1)).toEqual({
        status: UpstreamStatuses.UNREACHABLE,
        lastSyncedAt: SYNCED_BEFORE,
        lastError: UpstreamSyncFailures.TIMEOUT,
        version: 1,
        updatedBy: USER_A,
      });
    });

    it("leaves a disabled upstream disabled after a success", async () => {
      await seedSynced(UPSTREAM_1, WORKSPACE_A, UpstreamStatuses.DISABLED, null);

      await mark(UPSTREAM_1, SYNCED);

      expect(await syncState(UPSTREAM_1)).toMatchObject({
        status: UpstreamStatuses.DISABLED,
        lastSyncedAt: SYNCED_AT,
        version: 1,
      });
    });

    it("leaves a disabled upstream disabled after a failure", async () => {
      await seedSynced(UPSTREAM_1, WORKSPACE_A, UpstreamStatuses.DISABLED, null);

      await mark(UPSTREAM_1, FAILED);

      expect(await syncState(UPSTREAM_1)).toMatchObject({
        status: UpstreamStatuses.DISABLED,
        lastError: UpstreamSyncFailures.TIMEOUT,
        version: 1,
      });
    });

    it.each([SYNCED, FAILED])(
      "rejects another workspace's upstream and leaves it unchanged ($outcome)",
      async (result) => {
        await seedSynced(UPSTREAM_B, WORKSPACE_B, UpstreamStatuses.ACTIVE, null);
        const before = await syncState(UPSTREAM_B);

        const error = await rejectionOf(mark(UPSTREAM_B, result));

        // A missing method also rejects, and would leave the row unchanged.
        expect(error).not.toBeInstanceOf(TypeError);
        expect(await syncState(UPSTREAM_B)).toEqual(before);
      },
    );
  });

  it('throws "A stored upstream row is not valid." for a row the domain refuses', async () => {
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await admin.$executeRaw`ALTER TABLE upstreams DROP CONSTRAINT ck_upstreams__name`;
    await admin.$executeRaw`UPDATE upstreams SET name = 'Bad Name!' WHERE id = ${UPSTREAM_1}::uuid`;
    try {
      const error = await rejectionOf(
        inWorkspaceA((repository) =>
          repository.findById(WorkspaceId.create(WORKSPACE_A), UpstreamId.create(UPSTREAM_1)),
        ),
      );

      expect(String(error)).toContain("A stored upstream row is not valid.");
    } finally {
      await admin.$executeRaw`UPDATE upstreams SET name = 'github-mcp' WHERE id = ${UPSTREAM_1}::uuid`;
      await admin.$executeRaw`
        ALTER TABLE upstreams ADD CONSTRAINT ck_upstreams__name CHECK (name ~ '^[a-z0-9_-]{2,50}$')`;
    }
  });
});
