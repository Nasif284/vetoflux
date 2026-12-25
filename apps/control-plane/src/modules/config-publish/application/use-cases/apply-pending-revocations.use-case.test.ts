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
import { ApplyPendingRevocationsUseCase } from "./apply-pending-revocations.use-case.ts";

const NOW = new Date("2026-12-24T10:00:00Z");
const EARLIER = new Date("2026-12-24T09:00:00Z");
const workspace = (value: number): WorkspaceId =>
  WorkspaceId.create(`0193a5e0-7b1c-7d2e-8f3a-${value.toString().padStart(12, "0")}`);
const A = workspace(1);
const B = workspace(2);
const hexOf = (byte: number): string => Buffer.alloc(32, byte).toString("hex");

describe("ApplyPendingRevocationsUseCase", () => {
  let queue: InMemoryPublicationQueueRepository;
  let source: InMemoryBundleSourceRepository;
  let transaction: InMemoryConfigPublishTransaction;
  let store: RecordingConfigStore;
  let clock: FixedClock;
  let useCase: ApplyPendingRevocationsUseCase;

  /** A pending workspace with one active and one revoked key, both indexed. */
  function seed(workspaceId: WorkspaceId, active: number, revoked: number): void {
    queue.add(workspaceId, 5n);
    source.put(
      aConfigSnapshot({
        workspace: { id: workspaceId },
        keys: [aSnapshotKey(active), aSnapshotKey(revoked, { revokedAt: EARLIER })],
      }),
    );
    for (const byte of [active, revoked]) {
      store.keyIndex.set(hexOf(byte), {
        workspaceId: workspaceId.value,
        agentId: SNAPSHOT_AGENT_ID,
        version: 4n,
      });
    }
  }

  beforeEach(() => {
    queue = new InMemoryPublicationQueueRepository();
    source = new InMemoryBundleSourceRepository();
    transaction = new InMemoryConfigPublishTransaction({ queue, source });
    store = new RecordingConfigStore();
    clock = new FixedClock(NOW);
    useCase = new ApplyPendingRevocationsUseCase({ transaction, store, clock });
  });

  it("removes the revoked keys of every pending workspace and changes nothing else", async () => {
    seed(A, 1, 2);
    seed(B, 3, 4);

    const result = await useCase.execute();

    expect(result).toEqual({ pending: 2, oldestPendingMs: 2_000, failed: 0 });
    expect([...store.keyIndex.keys()]).toEqual([hexOf(1), hexOf(3)]);
    expect(new Set(store.writes)).toEqual(new Set(["deleteKeyIndex"]));
    expect(queue.statuses(A)).toEqual(["5:pending"]);
  });

  it("does nothing when no publication is pending", async () => {
    queue.add(A, 5n, PublicationStatuses.WRITTEN);

    expect(await useCase.execute()).toEqual({ pending: 0, oldestPendingMs: null, failed: 0 });
    expect(store.writes).toEqual([]);
  });

  it("applies one pending version once, and again when a newer change arrives", async () => {
    seed(A, 1, 2);
    await useCase.execute();
    await useCase.execute();
    expect(store.writes).toHaveLength(1);

    queue.add(A, 6n);
    await useCase.execute();

    expect(store.writes).toHaveLength(2);
  });

  it("leaves a workspace to the publisher that holds it, and tries again on the next run", async () => {
    seed(A, 1, 2);
    queue.lockedElsewhere.add(A.value);
    await useCase.execute();
    expect(store.writes).toEqual([]);

    queue.lockedElsewhere.clear();
    await useCase.execute();

    expect(store.keyIndex.has(hexOf(2))).toBe(false);
  });

  it("one failing workspace does not hold up the revocations of the others", async () => {
    seed(A, 1, 2);
    seed(B, 3, 4);
    source.failKeysFor(A);

    expect(await useCase.execute()).toMatchObject({ pending: 2, failed: 1 });
    expect(store.keyIndex.has(hexOf(4))).toBe(false);
  });

  it("tries a failing workspace again after 30 seconds, not on every run", async () => {
    seed(A, 1, 2);
    source.failKeysFor(A);
    await useCase.execute();
    expect(await useCase.execute()).toMatchObject({ failed: 0 });

    clock.advanceSeconds(30);

    expect(await useCase.execute()).toMatchObject({ failed: 1 });
  });

  it("stops a run after three failures and reaches the other workspaces on the next one", async () => {
    for (let index = 1; index <= 3; index += 1) {
      seed(workspace(10 + index), 10 + index, 20 + index);
      source.failKeysFor(workspace(10 + index));
    }
    seed(A, 1, 2);

    expect(await useCase.execute()).toMatchObject({ pending: 4, failed: 3 });
    expect(store.keyIndex.has(hexOf(2))).toBe(true);
    expect(await useCase.execute()).toMatchObject({ failed: 0 });
    expect(store.keyIndex.has(hexOf(2))).toBe(false);
  });

  it("throws at once when the store is unreachable, and applies everything later", async () => {
    seed(A, 1, 2);
    seed(B, 3, 4);
    store.fail("deleteKeyIndex");
    store.reachable = false;
    await expect(useCase.execute()).rejects.toMatchObject({
      code: ErrorCodes.DEPENDENCY_UNAVAILABLE,
    });
    expect(store.writes).toHaveLength(1);

    store.recover();
    store.reachable = true;
    await useCase.execute();

    expect([...store.keyIndex.keys()]).toEqual([hexOf(1), hexOf(3)]);
  });

  it("throws when the database is down", async () => {
    const down = new Error("connection refused");
    transaction.failNextBegin(down);

    await expect(useCase.execute()).rejects.toBe(down);
  });
});
