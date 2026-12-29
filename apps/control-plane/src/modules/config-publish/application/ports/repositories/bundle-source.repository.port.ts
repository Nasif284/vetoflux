import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IConfigSnapshot } from "../../../domain/value-objects/config-snapshot.value-object.ts";

export interface IBundleSourceRepository {
  /** Only for the workspace claimed in this transaction; throws when it cannot be read. */
  snapshot(workspaceId: WorkspaceId): Promise<IConfigSnapshot>;
  /** Keys that may no longer be used, those that stopped working last first. */
  inactiveKeyHashes(workspaceId: WorkspaceId, now: Date, limit: number): Promise<Uint8Array[]>;
  activeKeyHashes(workspaceId: WorkspaceId, now: Date): Promise<Uint8Array[]>;
}
