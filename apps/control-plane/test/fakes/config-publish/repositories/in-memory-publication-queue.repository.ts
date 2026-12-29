import type {
  IClaimedWorkspace,
  IFinishedPublication,
  IPendingWorkspace,
  IPublicationQueueRepository,
} from "../../../../src/modules/config-publish/application/ports/repositories/publication-queue.repository.port.ts";
import type { PublicationError } from "../../../../src/modules/config-publish/domain/enums/publication-error.enum.ts";
import {
  PublicationStatuses,
  type PublicationStatus,
} from "../../../../src/modules/config-publish/domain/enums/publication-status.enum.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import type { BundleHash } from "../../../../src/modules/config-publish/domain/value-objects/bundle-hash.value-object.ts";
import { ConfigVersion } from "../../../../src/modules/config-publish/domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export interface IPublicationRow {
  workspaceId: WorkspaceId;
  version: bigint;
  id: string;
  createdAt: Date;
  status: PublicationStatus;
  error: PublicationError | null;
  hash: string | null;
}

export class InMemoryPublicationQueueRepository implements IPublicationQueueRepository {
  readonly manualRequests: string[] = [];
  /** Workspaces another publisher holds. */
  readonly lockedElsewhere = new Set<string>();
  #rows: IPublicationRow[] = [];
  #failingRequests = new Set<string>();

  add(
    workspaceId: WorkspaceId,
    version: bigint,
    status: PublicationStatus = PublicationStatuses.PENDING,
    createdAt: Date = new Date("2026-12-24T09:59:58Z"),
  ): void {
    const id = this.publicationId(workspaceId, version);
    this.#rows.push({ workspaceId, version, id, createdAt, status, error: null, hash: null });
  }

  publicationId(workspaceId: WorkspaceId, version: bigint): string {
    return `publication:${workspaceId.value}:${version.toString()}`;
  }

  failRequestsFor(workspaceId: WorkspaceId): void {
    this.#failingRequests.add(workspaceId.value);
  }

  /** Each row as "version:status", oldest first. */
  statuses(workspaceId: WorkspaceId): string[] {
    return this.rows(workspaceId).map((row) => `${row.version.toString()}:${row.status}`);
  }

  rows(workspaceId: WorkspaceId): IPublicationRow[] {
    return this.#rows.filter((row) => row.workspaceId.equals(workspaceId));
  }

  save(): () => void {
    const saved = this.#rows.map((row) => ({ ...row }));
    return () => {
      this.#rows = saved;
    };
  }

  pendingWorkspaces(): Promise<IPendingWorkspace[]> {
    const pending = this.#rows.filter((row) => row.status === PublicationStatuses.PENDING);
    const ids = new Map(pending.map((row) => [row.workspaceId.value, row.workspaceId]));
    return Promise.resolve([...ids.values()].map((id) => this.#claimOf(id)));
  }

  claimNextWorkspace(options: { skip: readonly WorkspaceId[] }): Promise<IClaimedWorkspace | null> {
    const oldest = this.#rows.find(
      (row) =>
        row.status === PublicationStatuses.PENDING &&
        !this.lockedElsewhere.has(row.workspaceId.value) &&
        !options.skip.some((skipped) => skipped.equals(row.workspaceId)),
    );
    return Promise.resolve(oldest === undefined ? null : this.#claimOf(oldest.workspaceId));
  }

  tryLockWorkspace(workspaceId: WorkspaceId): Promise<boolean> {
    return Promise.resolve(!this.lockedElsewhere.has(workspaceId.value));
  }

  markWritten(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    outcome: { hash: BundleHash; publishedAt: Date },
  ): Promise<void> {
    const row = this.#pending(workspaceId).find((pending) => pending.version === version.value);
    if (row === undefined) {
      return Promise.reject(ConfigPublishErrors.publicationNotPending());
    }
    row.status = PublicationStatuses.WRITTEN;
    row.hash = outcome.hash.toHex();
    return Promise.resolve();
  }

  markSuperseded(workspaceId: WorkspaceId, below: ConfigVersion): Promise<void> {
    for (const row of this.#pending(workspaceId)) {
      if (row.version < below.value) {
        row.status = PublicationStatuses.SUPERSEDED;
      }
    }
    return Promise.resolve();
  }

  markFailed(workspaceId: WorkspaceId, error: PublicationError): Promise<void> {
    for (const row of this.#pending(workspaceId)) {
      row.status = PublicationStatuses.FAILED;
      row.error = error;
    }
    return Promise.resolve();
  }

  latestFinished(): Promise<IFinishedPublication[]> {
    const latest = new Map<string, IPublicationRow>();
    for (const row of this.#rows) {
      const seen = latest.get(row.workspaceId.value);
      if (seen === undefined || row.version > seen.version) {
        latest.set(row.workspaceId.value, row);
      }
    }
    return Promise.resolve(
      [...latest.values()]
        .filter((row) => row.status !== PublicationStatuses.PENDING)
        .map((row) => ({
          workspaceId: row.workspaceId,
          version: ConfigVersion.create(row.version),
          publicationId: row.id,
          written: row.status === PublicationStatuses.WRITTEN,
        })),
    );
  }

  isNewest(workspaceId: WorkspaceId, version: ConfigVersion): Promise<boolean> {
    return Promise.resolve(!this.rows(workspaceId).some((row) => row.version > version.value));
  }

  requestRepublish(workspaceId: WorkspaceId, above: ConfigVersion | null): Promise<void> {
    if (this.#failingRequests.has(workspaceId.value)) {
      return Promise.reject(new Error("could not serialize access"));
    }
    this.manualRequests.push(workspaceId.value);
    const versions = [above?.value ?? 0n, ...this.rows(workspaceId).map((row) => row.version)];
    this.add(workspaceId, versions.reduce((a, b) => (a > b ? a : b)) + 1n);
    return Promise.resolve();
  }

  #claimOf(workspaceId: WorkspaceId): IClaimedWorkspace {
    const rows = this.#pending(workspaceId);
    const newest = rows.reduce((a, b) => (a.version > b.version ? a : b));
    const oldest = rows.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
    return {
      workspaceId,
      newestPending: ConfigVersion.create(newest.version),
      publicationId: newest.id,
      oldestPendingAt: oldest.createdAt,
    };
  }

  #pending(workspaceId: WorkspaceId): IPublicationRow[] {
    return this.rows(workspaceId).filter((row) => row.status === PublicationStatuses.PENDING);
  }
}
