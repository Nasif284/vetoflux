import type { BundleSourceRepository } from "../../../../src/modules/config-publish/application/ports/repositories/bundle-source.repository.port.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import type { ConfigSnapshot } from "../../../../src/modules/config-publish/domain/value-objects/config-snapshot.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export class InMemoryBundleSourceRepository implements BundleSourceRepository {
  readonly #snapshots = new Map<string, ConfigSnapshot>();

  put(snapshot: ConfigSnapshot): void {
    this.#snapshots.set(snapshot.workspace.id.value, snapshot);
  }

  snapshot(workspaceId: WorkspaceId): Promise<ConfigSnapshot> {
    const snapshot = this.#snapshots.get(workspaceId.value);
    return snapshot === undefined
      ? Promise.reject(ConfigPublishErrors.snapshotMissing())
      : Promise.resolve(snapshot);
  }
}
