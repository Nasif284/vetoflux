import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryBundleSourceRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-bundle-source.repository.ts";
import { InMemoryPublicationQueueRepository } from "../../../../../test/fakes/config-publish/repositories/in-memory-publication-queue.repository.ts";
import { InMemoryConfigPublishTransaction } from "../../../../../test/fakes/config-publish/services/in-memory-config-publish-transaction.ts";
import { RecordingConfigStore } from "../../../../../test/fakes/config-publish/services/recording-config-store.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { PublicationStatuses } from "../../domain/enums/publication-status.enum.ts";
import { BundleHash } from "../../domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { ReconcilePublishedConfigUseCase } from "./reconcile-published-config.use-case.ts";

const A = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000aa");
const B = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-0000000000bb");

describe("ReconcilePublishedConfigUseCase", () => {
  let queue: InMemoryPublicationQueueRepository;
  let store: RecordingConfigStore;
  let useCase: ReconcilePublishedConfigUseCase;

  function pointAt(workspaceId: WorkspaceId, value: bigint): void {
    store.pointers.set(workspaceId.value, {
      version: ConfigVersion.create(value),
      hash: BundleHash.create(new Uint8Array(32)),
      publishedAt: new Date("2026-12-24T09:00:00Z"),
    });
  }

  beforeEach(() => {
    queue = new InMemoryPublicationQueueRepository();
    store = new RecordingConfigStore();
    useCase = new ReconcilePublishedConfigUseCase({
      transaction: new InMemoryConfigPublishTransaction({
        queue,
        source: new InMemoryBundleSourceRepository(),
      }),
      store,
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

  it.each([5n, 6n])("requests nothing when current is %s and 5 was written", async (value) => {
    pointAt(A, value);

    expect(await useCase.execute()).toEqual({ checked: 1, requested: 0, failed: 0 });
    expect(queue.manualRequests).toEqual([]);
  });

  it.each([PublicationStatuses.PENDING, PublicationStatuses.FAILED])(
    "leaves a workspace alone when its newest publication is %s",
    async (status) => {
      queue.add(A, 6n, status);

      expect(await useCase.execute()).toEqual({ checked: 0, requested: 0, failed: 0 });
      expect(queue.manualRequests).toEqual([]);
    },
  );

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
    store.fail("currentVersion");

    await expect(useCase.execute()).rejects.toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
    });
    expect(queue.manualRequests).toEqual([]);
  });
});
