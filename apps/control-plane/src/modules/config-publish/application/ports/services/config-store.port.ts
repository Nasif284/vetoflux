import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { KeyIndexEntry } from "../../../domain/services/bundle-content-rules.ts";
import type { BundleHash } from "../../../domain/value-objects/bundle-hash.value-object.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";

export interface PointerTarget {
  version: ConfigVersion;
  hash: BundleHash;
  publishedAt: Date;
}

export type PointerMove =
  { outcome: "moved"; previous: ConfigVersion | null } | { outcome: "not_moved" };

/** What gateways read. A call that throws `storeUnavailable` may still have been applied. */
export interface ConfigStore {
  currentVersion(workspaceId: WorkspaceId): Promise<ConfigVersion | null>;
  currentHash(workspaceId: WorkspaceId): Promise<BundleHash | null>;
  deleteKeyIndex(keyHashes: readonly Uint8Array[]): Promise<void>;
  writeBundle(workspaceId: WorkspaceId, version: ConfigVersion, bytes: Uint8Array): Promise<void>;
  setKeyIndex(
    workspaceId: WorkspaceId,
    version: ConfigVersion,
    entries: readonly KeyIndexEntry[],
  ): Promise<void>;
  /** Moves only to a higher version, and tells the gateways when it moved. */
  movePointer(workspaceId: WorkspaceId, target: PointerTarget): Promise<PointerMove>;
  /** Leaves a replaced bundle readable for one more hour. */
  expireBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void>;
  deleteBundle(workspaceId: WorkspaceId, version: ConfigVersion): Promise<void>;
}
