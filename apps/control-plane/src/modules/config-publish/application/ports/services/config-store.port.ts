import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IKeyIndexEntry } from "../../../domain/services/bundle-content-rules.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface IStoredPointer {
  version: ConfigVersion;
  hash: BundleHash;
  /** The publication row this came from; null when the pointer does not say. */
  publicationId: string | null;
  /** True when a credential could not be sealed for a reason that may pass. */
  needsRetry: boolean;
}

export interface IPointerTarget extends IStoredPointer {
  publicationId: string;
  publishedAt: Date;
}

/** What gateways read. A call that throws `storeUnavailable` may still have been applied. */
export interface IConfigStore {
  isReachable(): Promise<boolean>;
  current(workspaceId: WorkspaceId): Promise<IStoredPointer | null>;
  /** True when the bundle and an index entry for every one of these keys are stored. */
  holds(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    keyHashes: readonly Uint8Array[],
  ): Promise<boolean>;
  deleteKeyIndex(keyHashes: readonly Uint8Array[]): Promise<void>;
  /** The bundle disappears after a few minutes unless the pointer moves to it. */
  writeBundle(workspaceId: WorkspaceId, version: ConfigVersion, bytes: Uint8Array): Promise<void>;
  setKeyIndex(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    entries: readonly IKeyIndexEntry[],
  ): Promise<void>;
  /** Moves only up, tells the gateways, and keeps the replaced bundle for a few minutes. */
  movePointer(workspaceId: WorkspaceId, target: IPointerTarget): Promise<"moved" | "not_moved">;
  deleteBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void>;
}
