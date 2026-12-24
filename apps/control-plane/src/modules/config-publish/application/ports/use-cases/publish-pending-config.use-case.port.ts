import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PublicationError } from "../../../domain/enums/publication-error.enum.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface PublishPendingConfigInput {
  /** Workspaces that failed a moment ago, so one broken workspace never holds up the others. */
  skip: readonly WorkspaceId[];
}

export interface PublishedConfig {
  outcome: "published";
  workspaceId: WorkspaceId;
  version: ConfigVersion;
  /** Published without a credential, so the gateway blocks calls to them. */
  unavailableUpstreamIds: readonly string[];
  /** True when the replaced bundle got no expiry and stays in the store. */
  previousBundleKept: boolean;
}

export interface FailedPublish {
  outcome: "failed";
  workspaceId: WorkspaceId;
  reason: PublicationError;
  error: unknown;
}

export type PublishPendingConfigResult =
  | { outcome: "nothing_due" }
  | PublishedConfig
  | { outcome: "already_published"; workspaceId: WorkspaceId; version: ConfigVersion }
  | { outcome: "store_ahead"; workspaceId: WorkspaceId; version: ConfigVersion }
  | FailedPublish;

export interface PublishPendingConfig {
  /** Publishes at most one workspace. Throws only when no workspace could be claimed. */
  execute(input: PublishPendingConfigInput): Promise<PublishPendingConfigResult>;
}

export const PUBLISH_PENDING_CONFIG = Symbol("PublishPendingConfig");
