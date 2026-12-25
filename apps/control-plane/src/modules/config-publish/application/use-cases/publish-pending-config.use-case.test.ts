import { beforeEach, describe, expect, it } from "vitest";
import {
  aConfigSnapshot,
  aSnapshotAgent,
  aSnapshotKey,
  aSnapshotUpstream,
  SNAPSHOT_AGENT_ID,
  SNAPSHOT_UPSTREAM_ID,
  SNAPSHOT_WORKSPACE_ID as WORKSPACE,
} from "../../../../../test/builders/config-snapshot.builder.ts";
import { InMemoryBundleSourceRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-bundle-source.repository.ts";
import { InMemoryPublicationQueueRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-publication-queue.repository.ts";
import { FakeBundleEncoder } from "../../../../../test/fakes/config-publish/services/fake-bundle-encoder.ts";
import { FakeCredentialResealer } from "../../../../../test/fakes/config-publish/services/fake-credential-resealer.ts";
import { InMemoryConfigPublishTransaction } from "../../../../../test/fakes/config-publish/services/in-memory-config-publish-transaction.ts";
import { RecordingConfigStore } from "../../../../../test/fakes/config-publish/services/recording-config-store.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialStates } from "../../domain/enums/credential-state.enum.ts";
import { PublicationErrors } from "../../domain/enums/publication-error.enum.ts";
import { BundleContentRules } from "../../domain/services/bundle-content-rules.ts";
import { BundleHash } from "../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import type { StoreOperation } from "../../../../../test/fakes/config-publish/services/recording-config-store.ts";
import type { PublishPendingConfigResult } from "../ports/use-cases/publish-pending-config.use-case.port.ts";
import { PublishPendingConfigUseCase } from "./publish-pending-config.use-case.ts";

const NOW = new Date("2026-12-24T10:00:00Z");
const EARLIER = new Date("2026-12-24T09:00:00Z");
const OTHER_WORKSPACE = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000bb");
const OTHER_UPSTREAM = "0193a5e0-7b1c-7d2e-8f3a-0000000000b2";
const WRITE_BUDGET_MS = 5_000;

const version = (value: bigint): ConfigVersion => ConfigVersion.create(value);
const hexOf = (byte: number): string => Buffer.alloc(32, byte).toString("hex");

describe("PublishPendingConfigUseCase", () => {
  let queue: InMemoryPublicationQueueRepository;
  let source: InMemoryBundleSourceRepository;
  let transaction: InMemoryConfigPublishTransaction;
  let store: RecordingConfigStore;
  let resealer: FakeCredentialResealer;
  let encoder: FakeBundleEncoder;
  let clock: FixedClock;
  let useCase: PublishPendingConfigUseCase;

  function publish(skip: readonly WorkspaceId[] = []): Promise<PublishPendingConfigResult> {
    return useCase.execute({ skip });
  }

  function pointAt(
    value: bigint,
    publicationId: string | null = queue.publicationId(WORKSPACE, value),
  ): void {
    const workspaceId = WORKSPACE;
    store.pointers.set(workspaceId.value, {
      version: version(value),
      publicationId: publicationId ?? "",
      needsRetry: false,
      hash: BundleHash.create(new Uint8Array(32).fill(0xee)),
      publishedAt: EARLIER,
    });
    store.bundles.set(`${workspaceId.value}:${value.toString()}`, new Uint8Array([0xee]));
  }

  function indexKey(byte: number): void {
    store.keyIndex.set(hexOf(byte), {
      workspaceId: WORKSPACE.value,
      agentId: SNAPSHOT_AGENT_ID,
      version: 4n,
    });
  }

  beforeEach(() => {
    queue = new InMemoryPublicationQueueRepository();
    source = new InMemoryBundleSourceRepository();
    transaction = new InMemoryConfigPublishTransaction({ queue, source });
    store = new RecordingConfigStore();
    resealer = new FakeCredentialResealer();
    encoder = new FakeBundleEncoder();
    clock = new FixedClock(NOW);
    useCase = new PublishPendingConfigUseCase({
      transaction,
      store,
      resealer,
      encoder,
      rules: new BundleContentRules(),
      clock,
      writeBudgetMs: WRITE_BUDGET_MS,
    });
    queue.add(WORKSPACE, 5n);
    source.put(aConfigSnapshot());
  });

  describe("revocations", () => {
    beforeEach(() => {
      source.put(
        aConfigSnapshot({
          keys: [
            aSnapshotKey(1),
            aSnapshotKey(2, { revokedAt: EARLIER }),
            aSnapshotKey(3, { expiresAt: EARLIER }),
            aSnapshotKey(4, { agentId: "archived-agent", agentArchived: true }),
          ],
        }),
      );
      [1, 2, 3, 4].forEach(indexKey);
    });

    it("deletes keyidx entries for revoked, expired and archived-agent keys before building the bundle", async () => {
      let indexedWhenEncoding: string[] = [];
      const encode = encoder.encode.bind(encoder);
      encoder.encode = (content) => {
        indexedWhenEncoding = [...store.keyIndex.keys()];
        return encode(content);
      };

      await publish();

      expect(indexedWhenEncoding).toEqual([hexOf(1)]);
      expect([...store.keyIndex.keys()]).toEqual([hexOf(1)]);
    });

    it("applies the revocation deletes even when encoding fails, and leaves the rows pending", async () => {
      encoder.failFor(WORKSPACE.value);

      const result = await publish();

      expect(result).toMatchObject({
        outcome: "failed",
        workspaceId: WORKSPACE,
        reason: PublicationErrors.BUILD_FAILED,
      });
      expect([...store.keyIndex.keys()]).toEqual([hexOf(1)]);
      expect(store.writes).toEqual(["deleteKeyIndex"]);
      expect(queue.statuses(WORKSPACE)).toEqual(["5:pending"]);
    });
  });

  describe("write order", () => {
    it("writes the bundle before the key index and the key index before the pointer", async () => {
      await publish();

      expect(store.writes).toEqual(["deleteKeyIndex", "writeBundle", "setKeyIndex", "movePointer"]);
    });

    it("still applies the revocations when the pointer cannot be read", async () => {
      source.put(aConfigSnapshot({ keys: [aSnapshotKey(2, { revokedAt: EARLIER })] }));
      indexKey(2);
      store.unreadablePointers.add(WORKSPACE.value);

      const result = await publish();

      expect(result).toMatchObject({ outcome: "failed", reason: PublicationErrors.BUILD_FAILED });
      expect(store.keyIndex.size).toBe(0);
    });

    it("refuses a bundle over 8 MiB after applying the revocations", async () => {
      source.put(aConfigSnapshot({ keys: [aSnapshotKey(2, { revokedAt: EARLIER })] }));
      indexKey(2);
      encoder.bundleBytes = 8 * 1024 * 1024 + 1;

      const result = await publish();

      expect(result).toMatchObject({ outcome: "failed", reason: PublicationErrors.BUILD_FAILED });
      expect(store.keyIndex.size).toBe(0);
      expect(store.writes).toEqual(["deleteKeyIndex"]);
    });

    it("publishes a bundle of exactly 8 MiB", async () => {
      encoder.bundleBytes = 8 * 1024 * 1024;

      expect(await publish()).toMatchObject({ outcome: "published" });
    });
  });

  describe("a published workspace", () => {
    it("points at the encoded bundle, indexes the active keys and records the hash", async () => {
      const result = await publish();

      expect(result).toEqual({
        outcome: "published",
        workspaceId: WORKSPACE,
        version: version(5n),
        unavailableUpstreamIds: [],
        waitedMs: 2_000,
      });
      const pointer = store.pointers.get(WORKSPACE.value);
      expect(pointer?.version.value).toBe(5n);
      expect(pointer?.hash.toHex()).toBe(hexOf(1));
      expect(pointer?.publishedAt).toEqual(NOW);
      expect(pointer?.publicationId).toBe(queue.publicationId(WORKSPACE, 5n));
      expect(store.bundleVersions(WORKSPACE)).toEqual(["5"]);
      expect(store.keyIndex.get(hexOf(1))).toEqual({
        workspaceId: WORKSPACE.value,
        agentId: SNAPSHOT_AGENT_ID,
        version: 5n,
      });
      expect(queue.rows(WORKSPACE)).toMatchObject([{ status: "written", hash: hexOf(1) }]);
      expect(encoder.encoded[0]?.publishedAt).toEqual(NOW);
    });

    it("marks older pending rows superseded", async () => {
      queue = new InMemoryPublicationQueueRepository();
      [3n, 4n, 5n].forEach((value) => {
        queue.add(WORKSPACE, value);
      });
      transaction = new InMemoryConfigPublishTransaction({ queue, source });
      useCase = new PublishPendingConfigUseCase({
        transaction,
        store,
        resealer,
        encoder,
        rules: new BundleContentRules(),
        clock,
        writeBudgetMs: WRITE_BUDGET_MS,
      });

      await publish();

      expect(queue.statuses(WORKSPACE)).toEqual(["3:superseded", "4:superseded", "5:written"]);
      expect(store.bundleVersions(WORKSPACE)).toEqual(["5"]);
    });

    it("publishes a paused agent as paused, with its key still indexed", async () => {
      source.put(aConfigSnapshot({ agents: [aSnapshotAgent({ status: "paused" })] }));

      await publish();

      expect(encoder.encoded[0]?.agents).toMatchObject([{ status: "paused" }]);
      expect([...store.keyIndex.keys()]).toEqual([hexOf(1)]);
    });
  });

  describe("credentials", () => {
    it("reseals each credential for its own workspace, upstream and version", async () => {
      await publish();

      const [upstream] = encoder.encoded[0]?.upstreams ?? [];
      expect(upstream).toMatchObject({
        credentialState: CredentialStates.SEALED,
        credentialVersion: 2,
        credential: { kekId: "fake-gateway" },
      });
      expect(new TextDecoder().decode(upstream?.credential?.ciphertext)).toBe(
        `${WORKSPACE.value}|${SNAPSHOT_UPSTREAM_ID}|2`,
      );
    });

    it.each(["unusable", "throws"] as const)(
      "publishes an upstream as UNAVAILABLE when its credential will not reseal (%s), and still publishes the rest",
      async (how) => {
        resealer.failFor(SNAPSHOT_UPSTREAM_ID, how);
        source.put(
          aConfigSnapshot({
            upstreams: [aSnapshotUpstream(), aSnapshotUpstream({ id: OTHER_UPSTREAM })],
          }),
        );

        const result = await publish();

        expect(result).toMatchObject({
          outcome: "published",
          unavailableUpstreamIds: [SNAPSHOT_UPSTREAM_ID],
        });
        expect(encoder.encoded[0]?.upstreams).toMatchObject([
          { credentialState: CredentialStates.UNAVAILABLE, credential: null },
          { credentialState: CredentialStates.SEALED },
        ]);
      },
    );

    it.each([
      { how: "throws", needsRetry: true },
      { how: "unusable", needsRetry: false },
    ] as const)(
      "asks for a retry only when sealing may work later ($how: $needsRetry)",
      async ({ how, needsRetry }) => {
        resealer.failFor(SNAPSHOT_UPSTREAM_ID, how);

        await publish();

        expect(store.pointers.get(WORKSPACE.value)?.needsRetry).toBe(needsRetry);
      },
    );

    it("publishes an upstream as UNAVAILABLE when it needs a credential and none is stored", async () => {
      source.put(aConfigSnapshot({ upstreams: [aSnapshotUpstream({ credential: null })] }));

      const result = await publish();

      expect(result).toMatchObject({ unavailableUpstreamIds: [SNAPSHOT_UPSTREAM_ID] });
      expect(encoder.encoded[0]?.upstreams).toMatchObject([
        { credentialState: CredentialStates.UNAVAILABLE, credential: null, credentialVersion: 0 },
      ]);
    });

    it("sends no credential for an upstream that needs none, even when one is stored", async () => {
      source.put(aConfigSnapshot({ upstreams: [aSnapshotUpstream({ needsCredential: false })] }));

      const result = await publish();

      expect(result).toMatchObject({ unavailableUpstreamIds: [] });
      expect(encoder.encoded[0]?.upstreams).toMatchObject([
        { credentialState: CredentialStates.NONE, credential: null, credentialVersion: 0 },
      ]);
    });
  });

  describe("when the store already has this version or a newer one", () => {
    it("applies revocations and asks for a higher version when Redis is ahead", async () => {
      source.put(
        aConfigSnapshot({ keys: [aSnapshotKey(1), aSnapshotKey(2, { revokedAt: EARLIER })] }),
      );
      indexKey(2);
      pointAt(9n);

      const result = await publish();

      expect(result).toEqual({
        outcome: "store_ahead",
        workspaceId: WORKSPACE,
        version: version(5n),
      });
      expect(store.writes).toEqual(["deleteKeyIndex"]);
      expect(store.keyIndex.size).toBe(0);
      expect(queue.rows(WORKSPACE)).toMatchObject([
        { version: 5n, status: "failed", error: PublicationErrors.REDIS_AHEAD },
        { version: 10n, status: "pending" },
      ]);
    });

    it.each([null, "publication-from-before-the-restore"])(
      "never takes a used version number for this publication (Redis names %s)",
      async (publicationId) => {
        pointAt(5n, publicationId);

        const result = await publish();

        expect(result).toMatchObject({ outcome: "store_ahead" });
        expect(queue.statuses(WORKSPACE)).toEqual(["5:failed", "6:pending"]);
      },
    );

    it("marks row N written with Redis's hash when Redis already points at N", async () => {
      queue.add(WORKSPACE, 4n);
      pointAt(5n);
      source.put(
        aConfigSnapshot({ keys: [aSnapshotKey(1), aSnapshotKey(2, { revokedAt: EARLIER })] }),
      );
      indexKey(2);

      const result = await publish();

      expect(result).toMatchObject({ outcome: "already_published" });
      expect(store.writes).toEqual(["deleteKeyIndex", "setKeyIndex"]);
      expect([...store.keyIndex.keys()]).toEqual([hexOf(1)]);
      expect(queue.statuses(WORKSPACE)).toEqual(["5:written", "4:superseded"]);
      expect(queue.rows(WORKSPACE)[0]?.hash).toBe(hexOf(0xee));
      expect(encoder.encoded).toEqual([]);
    });

    it("sets no key entry for an earlier run once the write budget is used up", async () => {
      pointAt(5n);
      store.beforeCall = (called) => {
        if (called === "deleteKeyIndex") {
          clock.advanceSeconds(WRITE_BUDGET_MS / 1000 + 1);
        }
      };

      const result = await publish();

      expect(result).toMatchObject({ outcome: "failed" });
      expect(store.writes).toEqual(["deleteKeyIndex"]);
      expect(queue.statuses(WORKSPACE)).toEqual(["5:pending"]);
    });

    it("recovers on the next run when the commit fails after the pointer moved", async () => {
      transaction.failNextCommit(new Error("connection lost"));

      const first = await publish();
      const second = await publish();

      expect(first).toMatchObject({ outcome: "failed", workspaceId: WORKSPACE });
      expect(second).toMatchObject({ outcome: "already_published" });
      expect(store.writes.filter((operation) => operation === "movePointer")).toHaveLength(1);
      expect(queue.rows(WORKSPACE)).toMatchObject([{ status: "written", hash: hexOf(1) }]);
    });
  });

  describe("when the store fails", () => {
    const beforePointer: StoreOperation[] = ["writeBundle", "setKeyIndex", "movePointer"];

    it("deletes the new bundle and leaves rows pending when the pointer move fails", async () => {
      pointAt(4n);
      store.fail("movePointer");

      const result = await publish();

      expect(result).toMatchObject({
        outcome: "failed",
        reason: PublicationErrors.REDIS_UNAVAILABLE,
      });
      expect(store.bundleVersions(WORKSPACE)).toEqual(["4"]);
      expect(store.pointers.get(WORKSPACE.value)?.version.value).toBe(4n);
      expect(queue.statuses(WORKSPACE)).toEqual(["5:pending"]);
    });

    it.each([true, false])("says whether the store still answers (%s)", async (reachable) => {
      store.fail("writeBundle");
      store.reachable = reachable;

      expect(await publish()).toMatchObject({
        outcome: "failed",
        storeReachable: reachable,
        waitedMs: 2_000,
      });
    });

    it("keeps the bundle when the pointer move timed out but was applied", async () => {
      pointAt(4n);
      store.fail("movePointer", "applied_without_answer");

      const failed = await publish();
      store.recover();
      const retried = await publish();

      expect(failed).toMatchObject({ outcome: "failed" });
      expect(store.pointers.get(WORKSPACE.value)?.version.value).toBe(5n);
      expect(store.bundleVersions(WORKSPACE)).toContain("5");
      expect(retried).toMatchObject({ outcome: "already_published" });
    });

    it("keeps the bundle when it cannot tell where the pointer is", async () => {
      store.beforeCall = (operation) => {
        if (operation === "movePointer") {
          store.fail("movePointer", "applied_without_answer");
          store.fail("current");
        }
      };

      await publish();

      expect(store.writes).not.toContain("deleteBundle");
      expect(store.bundleVersions(WORKSPACE)).toEqual(["5"]);
    });

    it.each(beforePointer)(
      "never leaves a pointer to a missing bundle when %s fails",
      async (op) => {
        store.fail(op);

        const result = await publish();

        expect(result).toMatchObject({ outcome: "failed" });
        expect(store.pointers.size).toBe(0);
        expect(store.bundleVersions(WORKSPACE)).toEqual([]);
        expect(queue.statuses(WORKSPACE)).toEqual(["5:pending"]);
      },
    );

    it("leaves the bundle alone when the workspace lock may be gone, because it may be another publisher's", async () => {
      store.beforeCall = (operation) => {
        if (operation === "movePointer") {
          clock.advanceSeconds((2 * WRITE_BUDGET_MS) / 1000 + 1);
        }
      };
      store.fail("movePointer");

      await publish();

      expect(store.writes).not.toContain("deleteBundle");
      expect(store.bundleVersions(WORKSPACE)).toEqual(["5"]);
    });

    it("fails when another publisher moved the pointer in between, and keeps its bundle", async () => {
      store.beforeCall = (operation) => {
        if (operation === "movePointer") {
          pointAt(5n);
        }
      };

      const result = await publish();

      expect(result).toMatchObject({ outcome: "failed", workspaceId: WORKSPACE });
      expect(store.bundleVersions(WORKSPACE)).toEqual(["5"]);
      expect(queue.statuses(WORKSPACE)).toEqual(["5:pending"]);
    });

    it.each<StoreOperation>(["writeBundle", "setKeyIndex", "movePointer"])(
      "stops before %s once the write budget is used up, while it still holds the lock",
      async (operation) => {
        const order: StoreOperation[] = [
          "deleteKeyIndex",
          "writeBundle",
          "setKeyIndex",
          "movePointer",
        ];
        const slow = order[order.indexOf(operation) - 1];
        store.beforeCall = (called) => {
          if (called === slow) {
            clock.advanceSeconds(WRITE_BUDGET_MS / 1000 + 1);
          }
        };

        const result = await publish();

        // Not "Redis is unavailable": one slow workspace must not hold up the others.
        expect(result).toMatchObject({
          outcome: "failed",
          reason: PublicationErrors.BUILD_FAILED,
        });
        expect(store.writes).not.toContain(operation);
        expect(store.pointers.size).toBe(0);
      },
    );
  });

  describe("choosing work", () => {
    it("does nothing when no row is pending", async () => {
      await publish();
      store.writes.length = 0;

      expect(await publish()).toEqual({ outcome: "nothing_due" });
      expect(store.writes).toEqual([]);
    });

    it("publishes another workspace while a failing one is skipped", async () => {
      queue.add(OTHER_WORKSPACE, 5n);
      source.put(aConfigSnapshot({ workspace: { id: OTHER_WORKSPACE } }));
      encoder.failFor(WORKSPACE.value);

      const first = await publish();
      const second = await publish([WORKSPACE]);
      const third = await publish([WORKSPACE]);

      expect(first).toMatchObject({ outcome: "failed", workspaceId: WORKSPACE });
      expect(second).toMatchObject({ outcome: "published", workspaceId: OTHER_WORKSPACE });
      expect(third).toEqual({ outcome: "nothing_due" });
    });

    it("refuses to publish when the snapshot is not at the newest pending version", async () => {
      source.put(aConfigSnapshot({ workspace: { configVersion: version(6n) } }));

      const result = await publish();

      expect(result).toMatchObject({ outcome: "failed", reason: PublicationErrors.BUILD_FAILED });
      expect(store.writes).toEqual([]);
    });

    it("throws when nothing could be claimed because the database is down", async () => {
      const down = new Error("connection refused");
      transaction.failNextBegin(down);

      await expect(publish()).rejects.toBe(down);
    });
  });
});
