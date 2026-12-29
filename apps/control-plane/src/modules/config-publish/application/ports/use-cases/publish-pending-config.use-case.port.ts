import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PublicationError } from "../../../domain/enums/publication-error.enum.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface IPublishPendingConfigInput {
  /** Workspaces that failed a moment ago, so one broken workspace never holds up the others. */
  skip: readonly WorkspaceId[];
}

export interface IPublishedConfig {
  outcome: "published";
  workspaceId: WorkspaceId;
  version: ConfigVersion;
  /** Published without a credential, so the gateway blocks calls to them. */
  unavailableUpstreamIds: readonly string[];
  /** From the oldest change in this bundle until now. */
  waitedMs: number;
}

export interface IFailedPublish {
  outcome: "failed";
  workspaceId: WorkspaceId;
  reason: PublicationError;
  error: unknown;
  waitedMs: number;
  /** False when the store answers nobody, so trying other workspaces now is pointless. */
  storeReachable: boolean;
}

export type PublishPendingConfigResult =
  | { outcome: "nothing_due" }
  | IPublishedConfig
  | { outcome: "already_published"; workspaceId: WorkspaceId; version: ConfigVersion }
  /** The store holds other config at this version or above it; a higher one was requested. */
  | { outcome: "store_ahead"; workspaceId: WorkspaceId; version: ConfigVersion }
  | IFailedPublish;

export interface IPublishPendingConfig {
  /** Publishes at most one workspace. Throws only when no workspace could be claimed. */
  execute(input: IPublishPendingConfigInput): Promise<PublishPendingConfigResult>;
}

export const PUBLISH_PENDING_CONFIG = Symbol("PublishPendingConfig");
