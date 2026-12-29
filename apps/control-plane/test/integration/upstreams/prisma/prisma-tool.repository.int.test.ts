import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { PrismaToolRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-tool.repository.ts";
import { Tool } from "../../../../src/modules/upstreams/domain/entities/tool.entity.ts";
import { LabelSources } from "../../../../src/modules/upstreams/domain/enums/label-source.enum.ts";
import { ToolFingerprintStatuses } from "../../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolListFilters } from "../../../../src/modules/upstreams/domain/enums/tool-list-filter.enum.ts";
import { ToolStatuses } from "../../../../src/modules/upstreams/domain/enums/tool-status.enum.ts";
import { ToolFingerprintId } from "../../../../src/modules/upstreams/domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../../src/modules/upstreams/domain/value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { ToolName } from "../../../../src/shared/domain/value-objects/tool-name.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  WORKSPACE_A,
  WORKSPACE_B,
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
} from "../upstreams-seed.ts";
import {
  SEEDED_AT,
  buildFingerprint,
  buildTool,
  expectRowLocked,
  fingerprintId,
  hashesOf,
  insertFingerprintRow,
  seedAdminFingerprint,
  seedAdminTool,
  toolId,
  type ISeedTool,
} from "../tools-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_2 = rowId(102);
const UPSTREAM_B = rowId(190);
const TOOL_1 = toolId(1);
const TOOL_2 = toolId(2);
const TOOL_3 = toolId(3);
const TOOL_B = toolId(90);
const NO_FILTER = { upstreamId: null, status: null };
const FIRST_PAGE = Pagination.create(1, 50);
const LATER = new Date("2026-12-24T10:00:00Z");

const workspaceA = WorkspaceId.create(WORKSPACE_A);
const workspaceB = WorkspaceId.create(WORKSPACE_B);

describe("PrismaToolRepository", () => {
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
    await seedAdminUpstream(admin, UPSTREAM_1, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, UPSTREAM_2, WORKSPACE_A, "jira-mcp");
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
  });

  function inWorkspaceA<T>(work: (repository: PrismaToolRepository) => Promise<T>): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, (tx) =>
      work(new PrismaToolRepository(tx)),
    );
  }

  function seedTool(n: number, options: Partial<ISeedTool> = {}): Promise<void> {
    return seedAdminTool(admin, {
      id: toolId(n),
      upstreamId: UPSTREAM_1,
      fingerprintId: fingerprintId(n),
      name: `tool_${String(n)}`,
      ...options,
    });
  }

  function findById(id: string): Promise<Tool | null> {
    return inWorkspaceA((repository) => repository.findById(workspaceA, ToolId.create(id)));
  }

  async function existing(id: string): Promise<Tool> {
    const tool = await findById(id);
    if (tool === null) {
      throw new Error("expected the tool to exist");
    }
    return tool;
  }

  async function storedRow(id: string): Promise<Record<string, unknown> | undefined> {
    const rows = await admin.$queryRaw<Record<string, unknown>[]>`
      SELECT * FROM tools WHERE id = ${id}::uuid`;
    return rows[0];
  }

  // A copy of a stored tool with every changeable field replaced.
  function rewritten(tool: Tool, currentFingerprintId: string): Tool {
    const id = ToolFingerprintId.create(currentFingerprintId);
    return Tool.restore({
      id: tool.id,
      upstreamId: tool.upstreamId,
      name: tool.name,
      title: "A new title",
      currentFingerprintId: id,
      approvedFingerprintId: id,
      status: ToolStatuses.ACTIVE,
      labels: ToolLabels.create({
        readsPrivate: false,
        readsUntrusted: true,
        sendsExternal: false,
        writesData: true,
        canReceivePii: true,
      }),
      labelSource: LabelSources.CONFIRMED,
      firstSeenAt: tool.firstSeenAt,
      lastSeenAt: LATER,
      createdAt: tool.createdAt,
      updatedAt: LATER,
      archivedAt: LATER,
      version: tool.version + 1,
    });
  }

  describe("insert and findById", () => {
    it("inserts a tool before its fingerprint and reads back every field", async () => {
      const fingerprint = buildFingerprint({ id: fingerprintId(1), toolId: TOOL_1 });
      const tool = buildTool(fingerprint, UPSTREAM_1);

      await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, async (tx) => {
        await new PrismaToolRepository(tx).insert(workspaceA, [tool]);
        await insertFingerprintRow(tx, fingerprint);
      });
      const found = await existing(TOOL_1);

      expect(found.id.value).toBe(TOOL_1);
      expect(found.upstreamId.value).toBe(UPSTREAM_1);
      expect(found.name.value).toBe("search");
      expect(found.title).toBeNull();
      expect(found.currentFingerprintId.value).toBe(fingerprintId(1));
      expect(found.approvedFingerprintId).toBeNull();
      expect(found.status).toBe(ToolStatuses.HELD);
      expect(found.labels.equals(ToolLabels.conservativeDefault())).toBe(true);
      expect(found.labelSource).toBe(LabelSources.SUGGESTED);
      expect(found.firstSeenAt).toEqual(SEEDED_AT);
      expect(found.lastSeenAt).toEqual(SEEDED_AT);
      expect(found.createdAt).toEqual(SEEDED_AT);
      expect(found.updatedAt).toEqual(SEEDED_AT);
      expect(found.archivedAt).toBeNull();
      expect(found.version).toBe(1);
    });

    it("returns null for an unknown id and returns an archived tool", async () => {
      await seedTool(1, { archived: true });

      expect(await findById(TOOL_2)).toBeNull();
      expect((await existing(TOOL_1)).isArchived()).toBe(true);
    });
  });

  describe("listForUpstreamForUpdate", () => {
    function listFor(upstreamId: string, archivedNames: string[] = []) {
      return inWorkspaceA((repository) =>
        repository.listForUpstreamForUpdate(
          workspaceA,
          UpstreamId.create(upstreamId),
          archivedNames,
        ),
      );
    }

    it("leaves out archived tools that are not named", async () => {
      await seedTool(1);
      await seedTool(2, { archived: true });
      await seedTool(3, { archived: true });

      const listed = await listFor(UPSTREAM_1, ["tool_3", "tool_1", "unknown"]);

      expect(listed.map(({ tool }) => tool.id.value).sort()).toEqual([TOOL_1, TOOL_3]);
      expect((await listFor(UPSTREAM_1)).map(({ tool }) => tool.id.value)).toEqual([TOOL_1]);
    });

    it("returns the upstream's tools and named archived ones, with current and approved hashes", async () => {
      await seedTool(1, { approved: true, hashByte: 11 });
      await seedTool(2, { archived: true, hashByte: 12 });
      await seedTool(3, { upstreamId: UPSTREAM_2 });

      const listed = await listFor(UPSTREAM_1, ["tool_2"]);

      const byId = new Map(listed.map((entry) => [entry.tool.id.value, entry]));
      expect([...byId.keys()].sort()).toEqual([TOOL_1, TOOL_2]);
      expect(byId.get(TOOL_1)?.current.equals(hashesOf(11))).toBe(true);
      expect(byId.get(TOOL_1)?.approved?.equals(hashesOf(11))).toBe(true);
      expect(byId.get(TOOL_2)?.current.equals(hashesOf(12))).toBe(true);
      expect(byId.get(TOOL_2)?.approved).toBeNull();
      expect(byId.get(TOOL_2)?.tool.isArchived()).toBe(true);
    });

    it("gives the current and the approved hashes apart for a changed tool", async () => {
      await seedTool(1, { approved: true, hashByte: 11 });
      await seedAdminFingerprint(admin, { id: fingerprintId(2), toolId: TOOL_1, hashByte: 22 });
      await admin.$executeRaw`
        UPDATE tools
        SET current_fingerprint_id = ${fingerprintId(2)}::uuid, status = ${ToolStatuses.HELD}
        WHERE id = ${TOOL_1}::uuid`;

      const [entry] = await listFor(UPSTREAM_1);

      expect(entry?.current.equals(hashesOf(22))).toBe(true);
      expect(entry?.approved?.equals(hashesOf(11))).toBe(true);
    });

    it("locks the listed rows until the transaction ends", async () => {
      await seedTool(1);
      await seedTool(2, { archived: true });

      await inWorkspaceA(async (repository) => {
        const upstreamId = UpstreamId.create(UPSTREAM_1);
        await repository.listForUpstreamForUpdate(workspaceA, upstreamId, ["tool_2"]);
        await expectRowLocked(admin, "tools", TOOL_1);
        await expectRowLocked(admin, "tools", TOOL_2);
      });
    });
  });

  describe("findForUpdate", () => {
    it("locks the row until the transaction ends", async () => {
      await seedTool(1);

      await inWorkspaceA(async (repository) => {
        const found = await repository.findForUpdate(workspaceA, ToolId.create(TOOL_1));
        expect(found?.id.value).toBe(TOOL_1);
        await expectRowLocked(admin, "tools", TOOL_1);
      });
    });

    it("returns null for an unknown id", async () => {
      const found = await inWorkspaceA((repository) =>
        repository.findForUpdate(workspaceA, ToolId.create(TOOL_1)),
      );

      expect(found).toBeNull();
    });
  });

  describe("update", () => {
    it("saves every mutable field", async () => {
      await seedTool(1);
      await seedAdminFingerprint(admin, {
        id: fingerprintId(2),
        toolId: TOOL_1,
        name: "tool_1",
        hashByte: 2,
        status: ToolFingerprintStatuses.APPROVED,
      });
      const changed = rewritten(await existing(TOOL_1), fingerprintId(2));

      await inWorkspaceA((repository) => repository.update(workspaceA, [changed]));

      const found = await existing(TOOL_1);
      expect(found.title).toBe("A new title");
      expect(found.currentFingerprintId.value).toBe(fingerprintId(2));
      expect(found.approvedFingerprintId?.value).toBe(fingerprintId(2));
      expect(found.status).toBe(ToolStatuses.ACTIVE);
      expect(found.labels.equals(changed.labels)).toBe(true);
      expect(found.labelSource).toBe(LabelSources.CONFIRMED);
      expect(found.lastSeenAt).toEqual(LATER);
      expect(found.updatedAt).toEqual(LATER);
      expect(found.archivedAt).toEqual(LATER);
      expect(found.version).toBe(2);
      expect(found.createdAt).toEqual(SEEDED_AT);
    });

    it("stores disabled as the status of a disabled tool", async () => {
      await seedTool(1);
      const tool = await existing(TOOL_1);
      tool.changeSettings({ status: ToolStatuses.DISABLED }, 1, LATER);

      await inWorkspaceA((repository) => repository.update(workspaceA, [tool]));

      expect((await storedRow(TOOL_1))?.["status"]).toBe(ToolStatuses.DISABLED);
    });

    it("fails for a tool that is not stored", async () => {
      const fingerprint = buildFingerprint({ id: fingerprintId(1), toolId: TOOL_1 });
      const tool = buildTool(fingerprint, UPSTREAM_1);

      await expect(
        inWorkspaceA((repository) => repository.update(workspaceA, [tool])),
      ).rejects.toThrow();
    });
  });

  describe("many tools at once", () => {
    it("inserts and updates each tool with its own values", async () => {
      const build = (n: number) =>
        buildFingerprint({ id: fingerprintId(n), toolId: toolId(n), name: `tool_${String(n)}` });
      const fingerprints = [build(1), build(2)];
      await withWorkspace(app, { workspaceId: WORKSPACE_A, userId: USER_A }, async (tx) => {
        const tools = fingerprints.map((fingerprint) => buildTool(fingerprint, UPSTREAM_1));
        await new PrismaToolRepository(tx).insert(workspaceA, tools);
        for (const fingerprint of fingerprints) await insertFingerprintRow(tx, fingerprint);
      });
      const [first, second] = [await existing(TOOL_1), await existing(TOOL_2)];
      first.archive(LATER);
      second.changeSettings(
        { status: ToolStatuses.DISABLED, labels: { readsPrivate: false } },
        1,
        LATER,
      );

      await inWorkspaceA((repository) => repository.update(workspaceA, [first, second]));

      const [savedFirst, savedSecond] = [await existing(TOOL_1), await existing(TOOL_2)];
      expect(savedFirst.archivedAt).toEqual(LATER);
      expect(savedFirst.status).toBe(ToolStatuses.HELD);
      expect(savedFirst.title).toBeNull();
      expect(savedSecond.archivedAt).toBeNull();
      expect(savedSecond.status).toBe(ToolStatuses.DISABLED);
      expect(savedSecond.labels.readsPrivate).toBe(false);
      expect(savedSecond.approvedFingerprintId).toBeNull();
    });

    it("accepts empty lists", async () => {
      await inWorkspaceA(async (repository) => {
        await repository.insert(workspaceA, []);
        await repository.update(workspaceA, []);
      });
    });
  });

  describe("clearApprovals", () => {
    it("holds the upstream's active tools, keeps disabled ones disabled, and counts them", async () => {
      await seedTool(1, { approved: true });
      await seedTool(2, { approved: true, disabled: true });
      await seedTool(3, { approved: true, archived: true });
      await seedTool(4);
      await seedTool(5, { approved: true, upstreamId: UPSTREAM_2 });
      const untouched = [await storedRow(toolId(4)), await storedRow(toolId(5))];

      const cleared = await inWorkspaceA((repository) =>
        repository.clearApprovals(workspaceA, UpstreamId.create(UPSTREAM_1), LATER),
      );

      expect(cleared).toBe(3);
      const rows = [await storedRow(TOOL_1), await storedRow(TOOL_2), await storedRow(TOOL_3)];
      expect(rows.map((row) => row?.["approved_fingerprint_id"])).toEqual([null, null, null]);
      expect(rows.map((row) => row?.["status"])).toEqual(["held", "disabled", "held"]);
      expect(rows.map((row) => row?.["version"])).toEqual([2, 2, 2]);
      expect(rows[0]?.["updated_at"]).toEqual(LATER);
      expect([await storedRow(toolId(4)), await storedRow(toolId(5))]).toEqual(untouched);
    });
  });

  describe("markSeen", () => {
    it("changes only last_seen_at of the named tools", async () => {
      await seedTool(1);
      await seedTool(2);
      const before = await storedRow(TOOL_1);
      const untouched = await storedRow(TOOL_2);

      await inWorkspaceA((repository) =>
        repository.markSeen(workspaceA, [ToolId.create(TOOL_1)], LATER),
      );

      expect(await storedRow(TOOL_1)).toEqual({ ...before, last_seen_at: LATER });
      expect(await storedRow(TOOL_2)).toEqual(untouched);
    });

    it("accepts an empty list and changes nothing", async () => {
      await seedTool(1);
      const before = await storedRow(TOOL_1);

      await inWorkspaceA((repository) => repository.markSeen(workspaceA, [], LATER));

      expect(await storedRow(TOOL_1)).toEqual(before);
    });
  });

  describe("list", () => {
    function list(
      filter: Parameters<PrismaToolRepository["list"]>[1] = NO_FILTER,
      pagination: Pagination = FIRST_PAGE,
    ) {
      return inWorkspaceA((repository) => repository.list(workspaceA, filter, pagination));
    }

    function idsOf(page: { items: Tool[] }): string[] {
      return page.items.map((tool) => tool.id.value);
    }

    it("leaves out archived tools, in the items and in the total", async () => {
      await seedTool(1);
      await seedTool(2, { archived: true });

      const page = await list();

      expect(idsOf(page)).toEqual([TOOL_1]);
      expect(page.totalItems).toBe(1);
    });

    it("filters by upstream and by status", async () => {
      await seedTool(1, { approved: true });
      await seedTool(2);
      await seedTool(3, { disabled: true, upstreamId: UPSTREAM_2 });

      const ofSecond = await list({ upstreamId: UpstreamId.create(UPSTREAM_2), status: null });
      const active = await list({ upstreamId: null, status: ToolListFilters.ACTIVE });
      const held = await list({ upstreamId: null, status: ToolListFilters.HELD });
      const disabled = await list({ upstreamId: null, status: ToolListFilters.DISABLED });
      const none = await list({
        upstreamId: UpstreamId.create(UPSTREAM_2),
        status: ToolListFilters.HELD,
      });

      expect(idsOf(ofSecond)).toEqual([TOOL_3]);
      expect(idsOf(active)).toEqual([TOOL_1]);
      expect(idsOf(held)).toEqual([TOOL_2]);
      expect(idsOf(disabled)).toEqual([TOOL_3]);
      expect(active.totalItems).toBe(1);
      expect(none).toEqual({ items: [], totalItems: 0 });
    });

    it("pages in a stable order with the total of all matches", async () => {
      for (const n of [4, 2, 5, 1, 3]) {
        await seedTool(n);
      }

      const all = idsOf(await list());
      // An update moves the row on disk, which shows up a query without a full ORDER BY.
      await admin.$executeRaw`UPDATE tools SET title = 'moved' WHERE id = ${all[0]}::uuid`;
      const pages = [
        await list(NO_FILTER, Pagination.create(1, 2)),
        await list(NO_FILTER, Pagination.create(2, 2)),
        await list(NO_FILTER, Pagination.create(3, 2)),
      ];

      expect([...all].sort()).toEqual([1, 2, 3, 4, 5].map(toolId));
      expect(idsOf(await list())).toEqual(all);
      expect(pages.flatMap(idsOf)).toEqual(all);
      expect(pages.map((page) => page.totalItems)).toEqual([5, 5, 5]);
    });
  });

  it("counts the live tools of the workspace, not archived ones or another workspace's", async () => {
    await seedTool(1);
    await seedTool(2, { archived: true });
    await seedTool(91, { workspaceId: WORKSPACE_B, upstreamId: UPSTREAM_B });

    const count = await inWorkspaceA((repository) =>
      repository.countLive(WorkspaceId.create(WORKSPACE_A)),
    );

    expect(count).toBe(1);
  });

  describe("another workspace", () => {
    beforeEach(async () => {
      await seedTool(90, { workspaceId: WORKSPACE_B, upstreamId: UPSTREAM_B });
    });

    it("never reads workspace B's tool", async () => {
      const results = await inWorkspaceA(async (repository) => ({
        byId: await repository.findById(workspaceA, ToolId.create(TOOL_B)),
        askingForB: await repository.findById(workspaceB, ToolId.create(TOOL_B)),
        locked: await repository.findForUpdate(workspaceB, ToolId.create(TOOL_B)),
        ofUpstream: await repository.listForUpstreamForUpdate(
          workspaceB,
          UpstreamId.create(UPSTREAM_B),
          ["tool_90"],
        ),
        page: await repository.list(workspaceB, NO_FILTER, FIRST_PAGE),
      }));

      expect(results).toEqual({
        byId: null,
        askingForB: null,
        locked: null,
        ofUpstream: [],
        page: { items: [], totalItems: 0 },
      });
    });

    it("never updates workspace B's tool", async () => {
      const before = await storedRow(TOOL_B);
      const foreign = Tool.restore({
        id: ToolId.create(TOOL_B),
        upstreamId: UpstreamId.create(UPSTREAM_B),
        name: ToolName.create("tool_90"),
        title: "taken over",
        currentFingerprintId: ToolFingerprintId.create(fingerprintId(90)),
        approvedFingerprintId: null,
        status: ToolStatuses.DISABLED,
        labels: ToolLabels.conservativeDefault(),
        labelSource: LabelSources.CONFIRMED,
        firstSeenAt: SEEDED_AT,
        lastSeenAt: LATER,
        createdAt: SEEDED_AT,
        updatedAt: LATER,
        archivedAt: null,
        version: 2,
      });

      await expect(
        inWorkspaceA((repository) => repository.update(workspaceB, [foreign])),
      ).rejects.toThrow();

      expect(await storedRow(TOOL_B)).toEqual(before);
    });

    it("never clears the approvals of workspace B", async () => {
      await seedTool(91, { workspaceId: WORKSPACE_B, upstreamId: UPSTREAM_B, approved: true });
      const before = await storedRow(toolId(91));

      const cleared = await inWorkspaceA((repository) =>
        repository.clearApprovals(workspaceB, UpstreamId.create(UPSTREAM_B), LATER),
      );

      expect(cleared).toBe(0);
      expect(await storedRow(toolId(91))).toEqual(before);
    });

    it("never marks workspace B's tool as seen", async () => {
      const before = await storedRow(TOOL_B);

      await Promise.allSettled([
        inWorkspaceA((repository) =>
          repository.markSeen(workspaceB, [ToolId.create(TOOL_B)], LATER),
        ),
      ]);

      expect(await storedRow(TOOL_B)).toEqual(before);
    });
  });

  it("gives an error without the row's text for a stored tool the domain refuses", async () => {
    await seedTool(1);
    await admin.$executeRaw`ALTER TABLE tools DROP CONSTRAINT ck_tools__name`;
    await admin.$executeRaw`UPDATE tools SET name = 'row text marker!' WHERE id = ${TOOL_1}::uuid`;
    try {
      const error = await rejectionOf(findById(TOOL_1));

      expect((error as Error).message).toBe("A stored tool row is not valid.");
      expect(inspect(error, { depth: 10 })).not.toContain("row text marker");
    } finally {
      await admin.$executeRaw`UPDATE tools SET name = 'tool_1' WHERE id = ${TOOL_1}::uuid`;
      await admin.$executeRaw`
        ALTER TABLE tools ADD CONSTRAINT ck_tools__name CHECK (name ~ '^[A-Za-z0-9_./-]{1,128}$')`;
    }
  });
});
