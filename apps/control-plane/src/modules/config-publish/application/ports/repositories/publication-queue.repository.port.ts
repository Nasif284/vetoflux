import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PublicationError } from "../../../domain/enums/publication-error.enum.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface ClaimedWorkspace {
  workspaceId: WorkspaceId;
  /** The highest config version waiting to be published. */
  newestPending: ConfigVersion;
}

export interface WrittenVersion {
  workspaceId: WorkspaceId;
  version: ConfigVersion;
}

export interface PublicationQueueRepository {
  /** Locks the workspace that has waited longest and that no other publisher holds. */
  claimNextWorkspace(options: { skip: readonly WorkspaceId[] }): Promise<ClaimedWorkspace | null>;
  markWritten(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    outcome: { hash: BundleHash; publishedAt: Date },
  ): Promise<void>;
  /** Every pending row below this version. */
  markSuperseded(workspaceId: WorkspaceId, below: ConfigVersion): Promise<void>;
  /** Every pending row of the workspace. */
  markFailed(workspaceId: WorkspaceId, error: PublicationError): Promise<void>;
  /** Workspaces whose newest publication is written. */
  latestWritten(): Promise<WrittenVersion[]>;
  requestManual(workspaceId: WorkspaceId): Promise<void>;
}
