import type { IBundleSourceRepository } from "../../../../src/modules/config-publish/application/ports/repositories/bundle-source.repository.port.ts";
import { ConfigPublishErrors } from "../../../../src/modules/config-publish/domain/errors/config-publish.errors.ts";
import { BundleContentRules } from "../../../../src/modules/config-publish/domain/services/bundle-content-rules.ts";
import type { IConfigSnapshot } from "../../../../src/modules/config-publish/domain/value-objects/config-snapshot.value-object.ts";
import type { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";

export class InMemoryBundleSourceRepository implements IBundleSourceRepository {
  readonly #snapshots = new Map<string, IConfigSnapshot>();

  readonly #failing = new Set<string>();

  /** Makes only the key reads fail. */
  failKeysFor(workspaceId: WorkspaceId): void {
    this.#failing.add(workspaceId.value);
  }

  put(snapshot: IConfigSnapshot): void {
    this.#snapshots.set(snapshot.workspace.id.value, snapshot);
  }

  snapshot(workspaceId: WorkspaceId): Promise<IConfigSnapshot> {
    const snapshot = this.#snapshots.get(workspaceId.value);
    return snapshot === undefined
      ? Promise.reject(ConfigPublishErrors.snapshotMissing())
      : Promise.resolve(snapshot);
  }

  async inactiveKeyHashes(
    workspaceId: WorkspaceId,
    now: Date,
    limit: number,
  ): Promise<Uint8Array[]> {
    const { inactiveKeyHashes } = await this.#selected(workspaceId, now);
    return inactiveKeyHashes.slice(0, limit);
  }

  async activeKeyHashes(workspaceId: WorkspaceId, now: Date): Promise<Uint8Array[]> {
    const { activeKeys } = await this.#selected(workspaceId, now);
    return activeKeys.map(({ keyHash }) => keyHash);
  }

  async #selected(
    workspaceId: WorkspaceId,
    now: Date,
  ): Promise<ReturnType<BundleContentRules["select"]>> {
    if (this.#failing.has(workspaceId.value)) {
      throw new Error("the keys cannot be read");
    }
    return new BundleContentRules().select(await this.snapshot(workspaceId), now);
  }
}
