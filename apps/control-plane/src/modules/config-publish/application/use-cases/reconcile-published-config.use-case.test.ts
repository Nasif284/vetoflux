import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  aConfigSnapshot,
  aSnapshotKey,
  SNAPSHOT_AGENT_ID,
} from "../../../../../test/builders/config-snapshot.builder.ts";
import { InMemoryBundleSourceRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-bundle-source.repository.ts";
import { InMemoryPublicationQueueRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-publication-queue.repository.ts";
import { InMemoryConfigPublishTransaction } from "../../../../../test/fakes/config-publish/services/in-memory-config-publish-transaction.ts";
import { RecordingConfigStore } from "../../../../../test/fakes/config-publish/services/recording-config-store.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PublicationStatuses } from "../../domain/enums/publication-status.enum.ts";
import { BundleHash } from "../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { ReconcilePublishedConfigUseCase } from "./reconcile-published-config.use-case.ts";

const A = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const B = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000bb");

const NOW = new Date("2026-12-24T10:00:00Z");
const KEY_HASH = aSnapshotKey(1).keyHash;

describe("ReconcilePublishedConfigUseCase", () => {
  let queue: InMemoryPublicationQueueRepository;
  let store: RecordingConfigStore;
  let source: InMemoryBundleSourceRepository;
  let useCase: ReconcilePublishedConfigUseCase;

  function pointAt(
    workspaceId: WorkspaceId,
    value: bigint,
    overrides: { publicationId?: string; needsRetry?: boolean } = {},
  ): void {
    store.pointers.set(workspaceId.value, {
      version: ConfigVersion.create(value),
      hash: BundleHash.create(new Uint8Array(32)),
      publicationId: queue.publicationId(workspaceId, value),
      needsRetry: false,
      publishedAt: new Date("2026-12-24T09:00:00Z"),
      ...overrides,
    });
  }

  /** Everything a complete publication of version 5 leaves in the store. */
  function storeAll(): void {
    pointAt(A, 5n);
    store.bundles.set(`${A.value}:5`, new Uint8Array([1]));
    const entry = { workspaceId: A.value, agentId: SNAPSHOT_AGENT_ID, version: 5n };
    store.keyIndex.set(Buffer.from(KEY_HASH).toString("hex"), entry);
  }

  beforeEach(() => {
    queue = new InMemoryPublicationQueueRepository();
    source = new InMemoryBundleSourceRepository();
    source.put(aConfigSnapshot({ workspace: { id: A } }));
    store = new RecordingConfigStore();
    useCase = new ReconcilePublishedConfigUseCase({
      transaction: new InMemoryConfigPublishTransaction({ queue, source }),
      store,
      clock: new FixedClock(NOW),
    });
    queue.add(A, 5n, PublicationStatuses.WRITTEN);
  });

  it("requests a manual publication when current is missing", async () => {
    expect(await useCase.execute()).toEqual({ checked: 1, requested: 1, failed: 0 });
    expect(queue.manualRequests).toEqual([A.value]);
  });

  it("requests a manual publication when current is lower", async () => {
    pointAt(A, 4n);

    await useCase.execute();

    expect(queue.manualRequests).toEqual([A.value]);
  });

  it("requests nothing when pointer, bundle and keys are all there", async () => {
    storeAll();

    expect(await useCase.execute()).toEqual({ checked: 1, requested: 0, failed: 0 });
    expect(queue.manualRequests).toEqual([]);
  });

  it("requests a version above the store's when the store is ahead", async () => {
    storeAll();
    pointAt(A, 9n);

    expect(await useCase.execute()).toMatchObject({ requested: 1 });
    expect(queue.statuses(A)).toEqual(["5:written", "10:pending"]);
  });

  it.each<[string, () => void]>([
    [
      "the bundle is gone",
      () => {
        store.bundles.clear();
      },
    ],
    [
      "an active key has no entry",
      () => {
        store.keyIndex.clear();
      },
    ],
    [
      "the pointer names another publication of the same version",
      () => {
        pointAt(A, 5n, { publicationId: "from-before-a-restore" });
      },
    ],
    [
      "a credential could not be sealed last time",
      () => {
        pointAt(A, 5n, { needsRetry: true });
      },
    ],
  ])("requests a publication when %s", async (_name, damage) => {
    storeAll();
    damage();

    expect(await useCase.execute()).toEqual({ checked: 1, requested: 1, failed: 0 });
    expect(queue.statuses(A)).toEqual(["5:written", "6:pending"]);
  });

  it("does not miss the entry of a revoked key", async () => {
    storeAll();
    source.put(
      aConfigSnapshot({
        workspace: { id: A },
        keys: [aSnapshotKey(1), aSnapshotKey(2, { revokedAt: NOW })],
      }),
    );

    expect(await useCase.execute()).toMatchObject({ requested: 0 });
  });

  it("requests a publication when the newest one failed", async () => {
    storeAll();
    queue.add(A, 6n, PublicationStatuses.FAILED);

    expect(await useCase.execute()).toMatchObject({ requested: 1 });
    expect(queue.statuses(A)).toEqual(["5:written", "6:failed", "7:pending"]);
  });

  it("leaves a workspace alone when its newest publication is pending", async () => {
    queue.add(A, 6n, PublicationStatuses.PENDING);

    expect(await useCase.execute()).toEqual({ checked: 0, requested: 0, failed: 0 });
    expect(queue.manualRequests).toEqual([]);
  });

  it("requests nothing when a change arrived while it was checking", async () => {
    store.beforeCall = (operation) => {
      if (operation === "current") {
        queue.add(A, 6n);
      }
    };

    expect(await useCase.execute()).toMatchObject({ requested: 0, failed: 0 });
    expect(queue.manualRequests).toEqual([]);
  });

  it("still repairs the other workspaces when one pointer cannot be read", async () => {
    queue.add(B, 2n, PublicationStatuses.WRITTEN);
    store.unreadablePointers.add(A.value);

    expect(await useCase.execute()).toEqual({ checked: 2, requested: 1, failed: 1 });
    expect(queue.manualRequests).toEqual([B.value]);
  });

  it("still repairs the other workspaces when one request fails", async () => {
    queue.add(B, 2n, PublicationStatuses.WRITTEN);
    queue.failRequestsFor(A);

    expect(await useCase.execute()).toEqual({ checked: 2, requested: 1, failed: 1 });
    expect(queue.manualRequests).toEqual([B.value]);
  });

  it("throws and requests nothing when the store is unreachable", async () => {
    store.fail("current");
    store.reachable = false;

    await expect(useCase.execute()).rejects.toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
    });
    expect(queue.manualRequests).toEqual([]);
  });
});
