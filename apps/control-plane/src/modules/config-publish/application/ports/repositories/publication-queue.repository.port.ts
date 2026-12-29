import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PublicationError } from "../../../domain/enums/publication-error.enum.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface IPendingWorkspace {
  workspaceId: WorkspaceId;
  /** The highest config version waiting to be published. */
  newestPending: ConfigVersion;
  oldestPendingAt: Date;
}

export interface IClaimedWorkspace extends IPendingWorkspace {
  /** The id of the newest pending row. */
  publicationId: string;
}

export interface IFinishedPublication {
  workspaceId: WorkspaceId;
  version: ConfigVersion;
  publicationId: string;
  /** False when it failed. */
  written: boolean;
}

export interface IPublicationQueueRepository {
  /** Every workspace with a pending row, the one that has waited longest first. */
  pendingWorkspaces(): Promise<IPendingWorkspace[]>;
  /** Locks the workspace that has waited longest and that no other publisher holds. */
  claimNextWorkspace(options: { skip: readonly WorkspaceId[] }): Promise<IClaimedWorkspace | null>;
  /** False when another publisher holds the workspace. */
  tryLockWorkspace(workspaceId: WorkspaceId): Promise<boolean>;
  markWritten(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    outcome: { hash: BundleHash; publishedAt: Date },
  ): Promise<void>;
  /** Every pending row below this version. */
  markSuperseded(workspaceId: WorkspaceId, below: ConfigVersion): Promise<void>;
  /** Every pending row of the workspace. */
  markFailed(workspaceId: WorkspaceId, error: PublicationError): Promise<void>;
  /** The newest publication of each workspace, unless it is still pending. */
  latestFinished(): Promise<IFinishedPublication[]>;
  isNewest(workspaceId: WorkspaceId, version: ConfigVersion): Promise<boolean>;
  /** Asks for a publication above this version and above the workspace's own. */
  requestRepublish(workspaceId: WorkspaceId, above: ConfigVersion | null): Promise<void>;
}
