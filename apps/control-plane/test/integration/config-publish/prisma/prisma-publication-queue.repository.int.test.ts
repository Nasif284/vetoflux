import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import type { IClaimedWorkspace } from "../../../../src/modules/config-publish/application/ports/repositories/publication-queue.repository.port.ts";
import type { IConfigPublishRepositories } from "../../../../src/modules/config-publish/application/ports/services/config-publish-transaction.port.ts";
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

  function claim(skip: readonly WorkspaceId[] = []): Promise<IClaimedWorkspace | null> {
    return transaction.run(({ queue }) => queue.claimNextWorkspace({ skip }));
  }

  /** Claims, then keeps the transaction open until `release` is called. */
  function holdClaim(): {
    claimed: Promise<IClaimedWorkspace | null>;
    release: () => Promise<void>;
  } {
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let report: (claimed: IClaimedWorkspace | null) => void = () => undefined;
    const claimed = new Promise<IClaimedWorkspace | null>((resolve) => {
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
      expect(claimed?.oldestPendingAt).toEqual(new Date("2026-12-24T09:01:00Z"));
      const [newest] = await admin.$queryRaw<{ id: string }[]>`
        SELECT id::text AS "id" FROM config_publications
        WHERE workspace_id = ${WORKSPACE_B}::uuid AND config_version = 10`;
      expect(claimed?.publicationId).toBe(newest?.id);

      const pending = await transaction.run(({ queue }) => queue.pendingWorkspaces());
      expect(
        pending.map((row) => [row.workspaceId.value, row.newestPending.value, row.oldestPendingAt]),
      ).toEqual([
        [WORKSPACE_B, 10n, new Date("2026-12-24T09:01:00Z")],
        [WORKSPACE_A, 9n, new Date("2026-12-24T09:05:00Z")],
      ]);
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
      const locked = await transaction.run(({ queue }) => queue.tryLockWorkspace(A));
      await first.release();

      expect(second).toBeNull();
      expect(locked).toBe(false);
      expect(await transaction.run(({ queue }) => queue.tryLockWorkspace(A))).toBe(true);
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
        await queue.latestFinished();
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

  describe("latestFinished, isNewest and requestRepublish", () => {
    const { WRITTEN, FAILED } = PublicationStatuses;

    it("returns the newest row of each workspace unless it is pending, compared by number", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 9, status: FAILED });
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 10, status: WRITTEN });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1, status: WRITTEN });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 2 });

      const finished = await transaction.run(({ queue }) => queue.latestFinished());

      const [newest] = await admin.$queryRaw<{ id: string }[]>`
        SELECT id::text AS "id" FROM config_publications
        WHERE workspace_id = ${WORKSPACE_A}::uuid AND config_version = 10`;
      expect(finished).toEqual([
        { workspaceId: A, version: version(10), publicationId: newest?.id, written: true },
      ]);
    });

    it("reports a failed newest row of every workspace, and nothing for an empty queue", async () => {
      expect(await transaction.run(({ queue }) => queue.latestFinished())).toEqual([]);
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1, status: FAILED });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 1, status: WRITTEN });

      const finished = await transaction.run(({ queue }) => queue.latestFinished());

      expect(finished.map((row) => [row.workspaceId.value, row.written])).toEqual([
        [WORKSPACE_A, false],
        [WORKSPACE_B, true],
      ]);
    });

    it("tells whether a version is the workspace's newest", async () => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 4, status: WRITTEN });
      await seedPublication(admin, { workspaceId: WORKSPACE_B, version: 9 });
      const isNewest = (value: number): Promise<boolean> =>
        transaction.run(({ queue }) => queue.isNewest(A, version(value)));

      expect(await isNewest(4)).toBe(true);
      expect(await isNewest(3)).toBe(false);
    });

    it.each([
      { above: null, next: 5 },
      { above: 3, next: 5 },
      { above: 40, next: 41 },
    ])("requests one manual publication above $above and 4", async ({ above, next }) => {
      await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 4, status: WRITTEN });

      await transaction.run(({ queue }) =>
        queue.requestRepublish(A, above === null ? null : version(above)),
      );

      expect(await statusesOf(admin, WORKSPACE_A)).toEqual([
        "4:written",
        `${String(next)}:pending`,
      ]);
      expect((await claim())?.newestPending.value).toBe(BigInt(next));
    });
  });

  it("gives up on a transaction whose work never ends", async () => {
    const short = new PrismaConfigPublishTransaction(publisher, { timeoutMs: 100 });

    const run = short.run(() => new Promise<never>(() => undefined));

    expect(await rejectionOf(run)).toMatchObject({ code: ErrorCodes.INTERNAL });
  });

  it("every read in one transaction sees the same moment", async () => {
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 1 });

    const versions = await transaction.run(
      async ({ queue, source }: IConfigPublishRepositories) => {
        await queue.claimNextWorkspace({ skip: [] });
        await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 2 });
        const snapshot = await source.snapshot(A);
        return snapshot.workspace.configVersion.value;
      },
    );

    expect(versions).toBe(1n);
  });
});
