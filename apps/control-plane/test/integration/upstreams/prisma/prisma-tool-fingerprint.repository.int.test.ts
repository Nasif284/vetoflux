import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { PrismaToolFingerprintRepository } from "../../../../src/modules/upstreams/infrastructure/repositories/prisma-tool-fingerprint.repository.ts";
import { ToolFingerprint } from "../../../../src/modules/upstreams/domain/entities/tool-fingerprint.entity.ts";
import { ToolFingerprintStatuses } from "../../../../src/modules/upstreams/domain/enums/tool-fingerprint-status.enum.ts";
import { ToolDefinition } from "../../../../src/modules/upstreams/domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../../src/modules/upstreams/domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../../src/modules/upstreams/domain/value-objects/tool-id.value-object.ts";
import { UpstreamId } from "../../../../src/modules/upstreams/domain/value-objects/upstream-id.value-object.ts";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import { Pagination } from "../../../../src/shared/domain/value-objects/pagination.value-object.ts";
import { UserId } from "../../../../src/shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { withWorkspace } from "../../../../src/shared/infrastructure/prisma/rls-context.ts";
import {
  USER_A,
  USER_B,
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
  expectRowLocked,
  fingerprintId,
  hashesOf,
  seedAdminFingerprint,
  seedAdminTool,
  toolId,
} from "../tools-seed.ts";

const UPSTREAM_1 = rowId(101);
const UPSTREAM_B = rowId(190);
const TOOL_1 = toolId(1);
const TOOL_2 = toolId(2);
const TOOL_B = toolId(90);
const FIRST = fingerprintId(1);
const SECOND = fingerprintId(11);
const REVIEWED_AT = new Date("2026-12-24T10:00:00Z");

const workspaceA = WorkspaceId.create(WORKSPACE_A);

interface IStoredReview {
  status: string;
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

describe("PrismaToolFingerprintRepository", () => {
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
    await seedAdminUpstream(admin, UPSTREAM_B, WORKSPACE_B, "other-mcp");
    await seedAdminTool(admin, {
      id: TOOL_1,
      upstreamId: UPSTREAM_1,
      fingerprintId: FIRST,
      name: "search",
    });
    await seedAdminTool(admin, {
      id: TOOL_2,
      upstreamId: UPSTREAM_1,
      fingerprintId: fingerprintId(2),
      name: "read_file",
    });
    await seedAdminTool(admin, {
      id: TOOL_B,
      workspaceId: WORKSPACE_B,
      upstreamId: UPSTREAM_B,
      fingerprintId: fingerprintId(90),
    });
  });

  function inWorkspaceA<T>(
    work: (repository: PrismaToolFingerprintRepository) => Promise<T>,
    userId: string = USER_A,
  ): Promise<T> {
    return withWorkspace(app, { workspaceId: WORKSPACE_A, userId }, (tx) =>
      work(new PrismaToolFingerprintRepository(tx)),
    );
  }

  function findById(id: string, ofTool: string = TOOL_1): Promise<ToolFingerprint | null> {
    return inWorkspaceA((repository) =>
      repository.findById(workspaceA, ToolId.create(ofTool), ToolFingerprintId.create(id)),
    );
  }

  function findForUpdate(id: string, ofTool: string = TOOL_1): Promise<ToolFingerprint | null> {
    return inWorkspaceA((repository) =>
      repository.findForUpdate(workspaceA, ToolId.create(ofTool), ToolFingerprintId.create(id)),
    );
  }

  async function existing(id: string): Promise<ToolFingerprint> {
    const fingerprint = await findById(id);
    if (fingerprint === null) {
      throw new Error("expected the fingerprint to exist");
    }
    return fingerprint;
  }

  async function storedReview(id: string): Promise<IStoredReview | undefined> {
    const rows = await admin.$queryRaw<IStoredReview[]>`
      SELECT status, reviewed_by::text AS "reviewedBy", reviewed_at AS "reviewedAt"
      FROM tool_fingerprints WHERE id = ${id}::uuid`;
    return rows[0];
  }

  describe("insert", () => {
    it("stores a fingerprint and reads it back with its definition", async () => {
      const definition = {
        name: "search",
        title: "Search",
        description: "Finds things.",
        inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
        annotations: { readOnlyHint: true },
      };
      const fingerprint = ToolFingerprint.record({
        id: ToolFingerprintId.create(SECOND),
        toolId: ToolId.create(TOOL_1),
        hashes: hashesOf(21, 22),
        definition: ToolDefinition.create(definition),
        now: SEEDED_AT,
      });

      await inWorkspaceA((repository) => repository.insert(workspaceA, [fingerprint]));
      const found = await existing(SECOND);

      expect(found.id.value).toBe(SECOND);
      expect(found.toolId.value).toBe(TOOL_1);
      expect(found.hashes.equals(hashesOf(21, 22))).toBe(true);
      expect(found.definition.toJSON()).toEqual(definition);
      expect(found.definition.name.value).toBe("search");
      expect(found.definition.title).toBe("Search");
      expect(found.definition.description).toBe("Finds things.");
      expect(found.status).toBe(ToolFingerprintStatuses.PENDING_REVIEW);
      expect(found.reviewedBy).toBeNull();
      expect(found.reviewedAt).toBeNull();
      expect(found.createdAt).toEqual(SEEDED_AT);
    });
  });

  describe("findByHashes", () => {
    beforeEach(async () => {
      await seedAdminFingerprint(admin, { id: SECOND, toolId: TOOL_1, hashByte: 5 });
    });

    function findByHashes(description: number, schema: number) {
      return inWorkspaceA((repository) =>
        repository.findByHashes(workspaceA, [
          { toolId: ToolId.create(TOOL_1), hashes: hashesOf(description, schema) },
        ]),
      );
    }

    it("returns the fingerprint when both hashes match", async () => {
      expect((await findByHashes(5, 5)).map(({ id }) => id.value)).toEqual([SECOND]);
    });

    it.each([
      [5, 6],
      [6, 5],
    ])("returns nothing when only one hash matches (%i, %i)", async (description, schema) => {
      expect(await findByHashes(description, schema)).toEqual([]);
    });

    it("finds several at once, and never the same hashes of another tool or workspace", async () => {
      const wanted = [
        { toolId: ToolId.create(TOOL_1), hashes: hashesOf(5) },
        { toolId: ToolId.create(TOOL_1), hashes: hashesOf(77) },
        { toolId: ToolId.create(TOOL_B), hashes: hashesOf(5) },
      ];
      await seedAdminFingerprint(admin, {
        id: fingerprintId(91),
        toolId: TOOL_B,
        workspaceId: WORKSPACE_B,
        hashByte: 5,
      });
      await seedAdminFingerprint(admin, { id: fingerprintId(77), toolId: TOOL_1, hashByte: 77 });

      const found = await inWorkspaceA((repository) => repository.findByHashes(workspaceA, wanted));

      expect(found.map(({ id }) => id.value).sort()).toEqual([SECOND, fingerprintId(77)].sort());
      expect(await inWorkspaceA((repository) => repository.findByHashes(workspaceA, []))).toEqual(
        [],
      );
    });
  });

  describe("countForUpstream", () => {
    it("counts every definition of the upstream's tools, and none of another workspace", async () => {
      const count = (upstreamId: string) =>
        inWorkspaceA((repository) =>
          repository.countForUpstream(workspaceA, UpstreamId.create(upstreamId)),
        );
      const before = await count(UPSTREAM_1);
      await seedAdminFingerprint(admin, { id: SECOND, toolId: TOOL_1, hashByte: 5 });

      expect(await count(UPSTREAM_1)).toBe(before + 1);
      expect(await count(UPSTREAM_B)).toBe(0);
    });
  });

  describe.each([
    ["findById", findById],
    ["findForUpdate", findForUpdate],
  ])("%s", (_name, find) => {
    it("returns null for another tool's fingerprint", async () => {
      expect(await find(fingerprintId(2), TOOL_1)).toBeNull();
    });

    it("returns null for another workspace's fingerprint", async () => {
      expect(await find(fingerprintId(90), TOOL_B)).toBeNull();
    });

    it("returns null for an unknown id", async () => {
      expect(await find(fingerprintId(99))).toBeNull();
    });
  });

  describe("findForUpdate of a fingerprint", () => {
    it.each([ToolFingerprintStatuses.APPROVED, ToolFingerprintStatuses.REJECTED])(
      "still returns one that is already %s",
      async (status) => {
        await seedAdminFingerprint(admin, { id: SECOND, toolId: TOOL_1, hashByte: 5, status });

        const found = await findForUpdate(SECOND);

        expect(found?.status).toBe(status);
        expect(found?.reviewedBy?.value).toBe(USER_A);
      },
    );

    it("locks a pending one until the transaction ends", async () => {
      await inWorkspaceA(async (repository) => {
        const found = await repository.findForUpdate(
          workspaceA,
          ToolId.create(TOOL_1),
          ToolFingerprintId.create(FIRST),
        );
        expect(found?.id.value).toBe(FIRST);
        await expectRowLocked(admin, "tool_fingerprints", FIRST);
      });
    });
  });

  describe("markReviewed", () => {
    it.each([
      ["approve", ToolFingerprintStatuses.APPROVED],
      ["reject", ToolFingerprintStatuses.REJECTED],
    ] as const)("stores the status, reviewer and time (%s)", async (decision, status) => {
      const fingerprint = await existing(FIRST);
      fingerprint[decision](UserId.create(USER_A), REVIEWED_AT);

      await inWorkspaceA((repository) => repository.markReviewed(workspaceA, fingerprint));

      expect(await storedReview(FIRST)).toEqual({
        status,
        reviewedBy: USER_A,
        reviewedAt: REVIEWED_AT,
      });
    });

    it("refuses a second review and changes nothing", async () => {
      // Both copies are read while pending, so only the database can refuse the second one.
      const first = await existing(FIRST);
      const second = await existing(FIRST);
      first.approve(UserId.create(USER_A), REVIEWED_AT);
      second.reject(UserId.create(USER_B), new Date("2026-12-24T11:00:00Z"));
      await inWorkspaceA((repository) => repository.markReviewed(workspaceA, first));
      const stored = await storedReview(FIRST);

      const error = await rejectionOf(
        inWorkspaceA((repository) => repository.markReviewed(workspaceA, second), USER_B),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe(ErrorCodes.ALREADY_REVIEWED);
      expect(await storedReview(FIRST)).toEqual(stored);
    });

    it("lets exactly one of two parallel reviews win", async () => {
      let loaded = 0;
      let release: () => void = () => undefined;
      const bothLoaded = new Promise<void>((resolve) => {
        release = resolve;
      });

      function review(userId: string, decision: "approve" | "reject"): Promise<void> {
        return inWorkspaceA(async (repository) => {
          const fingerprint = await repository.findById(
            workspaceA,
            ToolId.create(TOOL_1),
            ToolFingerprintId.create(FIRST),
          );
          if (fingerprint === null) {
            throw new Error("expected the fingerprint to exist");
          }
          loaded += 1;
          if (loaded === 2) {
            release();
          }
          await bothLoaded;
          fingerprint[decision](UserId.create(userId), REVIEWED_AT);
          await repository.markReviewed(workspaceA, fingerprint);
        }, userId);
      }

      const [approval, rejection] = await Promise.allSettled([
        review(USER_A, "approve"),
        review(USER_B, "reject"),
      ]);

      const losers = [approval, rejection].filter((result) => result.status === "rejected");
      expect(losers).toHaveLength(1);
      expect((losers[0]?.reason as DomainError).code).toBe(ErrorCodes.ALREADY_REVIEWED);
      const approvalWon = approval.status === "fulfilled";
      expect(await storedReview(FIRST)).toEqual({
        status: approvalWon ? ToolFingerprintStatuses.APPROVED : ToolFingerprintStatuses.REJECTED,
        reviewedBy: approvalWon ? USER_A : USER_B,
        reviewedAt: REVIEWED_AT,
      });
    });
  });

  describe("listByTool", () => {
    beforeEach(async () => {
      await seedAdminFingerprint(admin, {
        id: SECOND,
        toolId: TOOL_1,
        hashByte: 5,
        createdAt: "2026-12-23T09:00:00Z",
      });
      await seedAdminFingerprint(admin, {
        id: fingerprintId(12),
        toolId: TOOL_1,
        hashByte: 6,
        createdAt: "2026-12-24T09:00:00Z",
      });
    });

    function list(pagination: Pagination, ofTool: string = TOOL_1) {
      return inWorkspaceA((repository) =>
        repository.listByTool(workspaceA, ToolId.create(ofTool), pagination),
      );
    }

    it("returns this tool's fingerprints, newest first, in pages with the total", async () => {
      const first = await list(Pagination.create(1, 2));
      const second = await list(Pagination.create(2, 2));

      expect(first.items.map((item) => item.id.value)).toEqual([fingerprintId(12), SECOND]);
      expect(second.items.map((item) => item.id.value)).toEqual([FIRST]);
      expect(first.totalItems).toBe(3);
      expect(second.totalItems).toBe(3);
    });

    it("returns nothing for another workspace's tool", async () => {
      expect(await list(Pagination.create(1, 20), TOOL_B)).toEqual({ items: [], totalItems: 0 });
    });
  });
});
