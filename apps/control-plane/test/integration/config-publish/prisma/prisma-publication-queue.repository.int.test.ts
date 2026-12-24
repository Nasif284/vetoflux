import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import type { ClaimedWorkspace } from "../../../../src/modules/config-publish/application/ports/repositories/publication-queue.repository.port.ts";
import type { ConfigPublishRepositories } from "../../../../src/modules/config-publish/application/ports/services/config-publish-transaction.port.ts";
import { PublicationErrors } from "../../../../src/modules/config-publish/domain/enums/publication-error.enum.ts";
import { PublicationStatuses } from "../../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { BundleHash } from "../../../../src/modules/config-publish/domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import { PrismaConfigPublishTransaction } from "../../../../src/modules/config-publish/infrastructure/services/prisma/prisma-config-publish-transaction.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import {
  rejectionOf,
  requireUrl,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../../upstreams/upstreams-seed.ts";
import { publicationsOf, seedPublication, statusesOf } from "../publications-seed.ts";

const A = WorkspaceId.create(WORKSPACE_A);
const B = WorkspaceId.create(WORKSPACE_B);
const PUBLISHED_AT = new Date("2026-12-24T10:00:00.123Z");
const HASH = BundleHash.create(new Uint8Array(32).fill(0xcd));

const version = (value: number): ConfigVersion => ConfigVersion.create(BigInt(value));

describe("PrismaPublicationQueueRepository and PrismaConfigPublishTransaction", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let publisher: PrismaClient;
  let transaction: PrismaConfigPublishTransaction;

  function claim(skip: readonly WorkspaceId[] = []): Promise<ClaimedWorkspace | null> {
    return transaction.run(({ queue }) => queue.claimNextWorkspace({ skip }));
  }

  /** Claims, then keeps the transaction open until `release` is called. */
  function holdClaim(): {
    claimed: Promise<ClaimedWorkspace | null>;
    release: () => Promise<void>;
  } {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let report: (claimed: ClaimedWorkspace | null) => void = () => undefined;
    const claimed = new Promise<ClaimedWorkspace | null>((resolve) => {
      report = resolve;
    });
    const finished = transaction.run(async ({ queue }) => {
      report(await queue.claimNextWorkspace({ skip: [] }));
      await gate;
    });
    return {
      claimed,
      release: async () => {
        open();
        await finished;
      },
    };
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    publisher = createPrismaClient(requireUrl(urls, "s4_publisher"));
    transaction = new PrismaConfigPublishTransaction(publisher, { timeoutMs: 10_000 });
  });

  afterAll(async () => {
    await Promise.all([admin.$disconnect(), publisher.$disconnect()]);
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
  });

  describe("claimNextWorkspace", () => {
    it("returns null when nothing is pending", async () => {
      await seedPublication(admin, {
        workspaceId: WORKSPACE_A,
        version: 1,
        status: PublicationStatuses.WRITTEN,
      });

      expect(await claim()).toBeNull();
    });

    it("claims the workspace that has waited longest, at its newest pending version", async () => {
      await seedPublication(admin, {
        workspaceId: WORKSPACE_A,
        version: 9,
        createdAt: "2026-12-24T09:05:00Z",
      });
      await seedPublication(admin, {
        workspaceId: WORKSPACE_B,
        version: 9,
        createdAt: "2026-12-24T09:01:00Z",
      });
      await seedPublication(admin, {
        workspaceId: WORKSPACE_B,
        version: 10,
        createdAt: "2026-12-24T09:09:00Z",
      });

      const claimed = await claim();

      expect(claimed?.workspaceId.value).toBe(WORKSPACE_B);
      expect(claimed?.newestPending.value).toBe(10n);
    });

    it("leaves out the skipped workspaces", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1 });

      expect((await claim([A]))?.workspaceId.value).toBe(WORKSPACE_B);
      expect((await claim([B]))?.workspaceId.value).toBe(WORKSPACE_A);
      expect(await claim([A, B])).toBeNull();
    });

    it("two publishers on one workspace: one claims it, the other skips (advisory lock)", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
      const first = holdClaim();
      expect((await first.claimed)?.workspaceId.value).toBe(WORKSPACE_A);

      const second = await claim();
      await first.release();

      expect(second).toBeNull();
      expect((await claim())?.workspaceId.value).toBe(WORKSPACE_A);
    });

    it("a second publisher takes the next workspace while the first is busy", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1 });
      const first = holdClaim();
      const taken = (await first.claimed)?.workspaceId.value;

      const second = (await claim())?.workspaceId.value;
      await first.release();

      expect([taken, second].sort()).toEqual([WORKSPACE_A, WORKSPACE_B]);
    });

    it("refuses a claim whose rows another publisher finished after its reads began", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

      const stale = transaction.run(async ({ queue }) => {
        // The first read fixes what this transaction sees.
        await queue.latestWritten();
        await transaction.run((other) =>
          other.queue.markWritten(A, version(1), { hash: HASH, publishedAt: PUBLISHED_AT }),
        );
        return queue.claimNextWorkspace({ skip: [] });
      });

      await expect(stale).rejects.toThrow(/could not serialize|write conflict/i);
    });
  });

  describe("finishing rows", () => {
    beforeEach(async () => {
      for (const value of [1, 2, 3]) {
        await seedPublication(admin, { workspaceId: WORKSPACE_A, version: value });
      }
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 2 });
    });

    it("marks one version written and the ones below superseded, in one workspace", async () => {
      await transaction.run(async ({ queue }) => {
        await queue.markWritten(A, version(3), { hash: HASH, publishedAt: PUBLISHED_AT });
        await queue.markSuperseded(A, version(3));
      });

      const rows = await publicationsOf(admin, WORKSPACE_A);
      expect(rows.map((row) => row.status)).toEqual(["superseded", "superseded", "written"]);
      expect(rows[2]).toMatchObject({ hash: HASH.toHex(), publishedAt: PUBLISHED_AT, error: null });
      expect(rows[0]).toMatchObject({ hash: null, publishedAt: null });
      expect(await statusesOf(admin, WORKSPACE_B)).toEqual(["2:pending"]);
    });

    it("leaves a newer pending row alone", async () => {
      await transaction.run(({ queue }) => queue.markSuperseded(A, version(2)));

      expect(await statusesOf(admin, WORKSPACE_A)).toEqual([
        "1:superseded",
        "2:pending",
        "3:pending",
      ]);
    });

    it("marks every pending row failed with its category", async () => {
      await transaction.run(({ queue }) => queue.markFailed(A, PublicationErrors.REDIS_AHEAD));

      const rows = await publicationsOf(admin, WORKSPACE_A);
      expect(rows.map((row) => [row.status, row.error])).toEqual([
        ["failed", "redis_ahead"],
        ["failed", "redis_ahead"],
        ["failed", "redis_ahead"],
      ]);
      expect(await statusesOf(admin, WORKSPACE_B)).toEqual(["2:pending"]);
    });

    it("refuses to write a row that is no longer pending", async () => {
      const markWritten = (): Promise<void> =>
        transaction.run(({ queue }) =>
          queue.markWritten(A, version(3), { hash: HASH, publishedAt: PUBLISHED_AT }),
        );
      await markWritten();

      expect(await rejectionOf(markWritten())).toMatchObject({ code: ErrorCodes.CONFLICT });
    });

    it("undoes everything when the work throws", async () => {
      const failure = new Error("store failed");

      const run = transaction.run(async ({ queue }) => {
        await queue.markWritten(A, version(3), { hash: HASH, publishedAt: PUBLISHED_AT });
        throw failure;
      });

      await expect(run).rejects.toBe(failure);
      expect(await statusesOf(admin, WORKSPACE_A)).toEqual(["1:pending", "2:pending", "3:pending"]);
    });
  });

  describe("latestWritten and requestManual", () => {
    it("returns only workspaces whose newest row is written, compared by number", async () => {
      const written = PublicationStatuses.WRITTEN;
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 9, status: written });
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 10, status: written });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1, status: written });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 2 });

      const latest = await transaction.run(({ queue }) => queue.latestWritten());

      expect(latest.map((row) => [row.workspaceId.value, row.version.value])).toEqual([
        [WORKSPACE_A, 10n],
      ]);
    });

    it("requests one manual publication at the next version", async () => {
      await seedPublication(admin, {
        workspaceId: WORKSPACE_A,
        version: 4,
        status: PublicationStatuses.WRITTEN,
      });

      await transaction.run(({ queue }) => queue.requestManual(A));

      expect(await statusesOf(admin, WORKSPACE_A)).toEqual(["4:written", "5:pending"]);
      expect((await claim())?.newestPending.value).toBe(5n);
    });
  });

  it("every read in one transaction sees the same moment", async () => {
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    const versions = await transaction.run(async ({ queue, source }: ConfigPublishRepositories) => {
      await queue.claimNextWorkspace({ skip: [] });
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 2 });
      const snapshot = await source.snapshot(A);
      return snapshot.workspace.configVersion.value;
    });

    expect(versions).toBe(1n);
  });
});
