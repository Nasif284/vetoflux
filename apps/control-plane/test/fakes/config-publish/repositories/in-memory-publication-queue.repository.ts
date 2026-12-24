import type {
  ClaimedWorkspace,
  PublicationQueueRepository,
  WrittenVersion,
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

export interface PublicationRow {
  workspaceId: WorkspaceId;
  version: bigint;
  status: PublicationStatus;
  error: PublicationError | null;
  hash: string | null;
}

export class InMemoryPublicationQueueRepository implements PublicationQueueRepository {
  readonly manualRequests: string[] = [];
  #rows: PublicationRow[] = [];
  #failingRequests = new Set<string>();

  add(
    workspaceId: WorkspaceId,
    version: bigint,
    status: PublicationStatus = PublicationStatuses.PENDING,
  ): void {
    this.#rows.push({ workspaceId, version, status, error: null, hash: null });
  }

  failRequestsFor(workspaceId: WorkspaceId): void {
    this.#failingRequests.add(workspaceId.value);
  }

  /** Each row as "version:status", oldest first. */
  statuses(workspaceId: WorkspaceId): string[] {
    return this.rows(workspaceId).map((row) => `${row.version.toString()}:${row.status}`);
  }

  rows(workspaceId: WorkspaceId): PublicationRow[] {
    return this.#rows.filter((row) => row.workspaceId.equals(workspaceId));
  }

  save(): () => void {
    const saved = this.#rows.map((row) => ({ ...row }));
    return () => {
      this.#rows = saved;
    };
  }

  claimNextWorkspace(options: { skip: readonly WorkspaceId[] }): Promise<ClaimedWorkspace | null> {
    const oldest = this.#rows.find(
      (row) =>
        row.status === PublicationStatuses.PENDING &&
        !options.skip.some((skipped) => skipped.equals(row.workspaceId)),
    );
    if (oldest === undefined) {
      return Promise.resolve(null);
    }
    const versions = this.#pending(oldest.workspaceId).map((row) => row.version);
    const newest = versions.reduce((a, b) => (a > b ? a : b));
    return Promise.resolve({
      workspaceId: oldest.workspaceId,
      newestPending: ConfigVersion.create(newest),
    });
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

  latestWritten(): Promise<WrittenVersion[]> {
    const latest = new Map<string, PublicationRow>();
    for (const row of this.#rows) {
      const seen = latest.get(row.workspaceId.value);
      if (seen === undefined || row.version > seen.version) {
        latest.set(row.workspaceId.value, row);
      }
    }
    return Promise.resolve(
      [...latest.values()]
        .filter((row) => row.status === PublicationStatuses.WRITTEN)
        .map((row) => ({
          workspaceId: row.workspaceId,
          version: ConfigVersion.create(row.version),
        })),
    );
  }

  requestManual(workspaceId: WorkspaceId): Promise<void> {
    if (this.#failingRequests.has(workspaceId.value)) {
      return Promise.reject(new Error("could not serialize access"));
    }
    this.manualRequests.push(workspaceId.value);
    return Promise.resolve();
  }

  #pending(workspaceId: WorkspaceId): PublicationRow[] {
    return this.rows(workspaceId).filter((row) => row.status === PublicationStatuses.PENDING);
  }
}
