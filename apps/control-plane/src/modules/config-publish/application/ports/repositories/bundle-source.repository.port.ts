import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ConfigSnapshot } from "../../../domain/value-objects/config-snapshot.value-object.ts";

export interface BundleSourceRepository {
  /** Only for the workspace claimed in this transaction; throws when it cannot be read. */
  snapshot(workspaceId: WorkspaceId): Promise<ConfigSnapshot>;
}
