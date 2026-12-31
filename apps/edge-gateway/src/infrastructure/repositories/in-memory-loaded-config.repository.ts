import type {
  ILoadedConfig,
  ILoadedConfigRepository,
} from "../../application/ports/repositories/loaded-config.repository.port.ts";
import type { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";

const MAX_WORKSPACES = 200;

export class InMemoryLoadedConfigRepository implements ILoadedConfigRepository {
  // A Map keeps insertion order, so the first entry is the least recently used one.
  readonly #loaded = new Map<string, ILoadedConfig>();

  find(workspaceId: WorkspaceId): ILoadedConfig | null {
    const loaded = this.#loaded.get(workspaceId.value);
    if (loaded === undefined) {
      return null;
    }
    this.#loaded.delete(workspaceId.value);
    this.#loaded.set(workspaceId.value, loaded);
    return loaded;
  }

  peek(workspaceId: WorkspaceId): ILoadedConfig | null {
    return this.#loaded.get(workspaceId.value) ?? null;
  }

  save(loaded: ILoadedConfig): void {
    // Set without a delete, so a background refresh leaves the workspace at its place in the order.
    this.#loaded.set(loaded.config.workspaceId.value, loaded);
    if (this.#loaded.size > MAX_WORKSPACES) {
      const [oldest] = this.#loaded.keys();
      if (oldest !== undefined) {
        this.#loaded.delete(oldest);
      }
    }
  }

  /** Does not count as a use. */
  workspaceIds(): readonly WorkspaceId[] {
    return Array.from(this.#loaded.values(), ({ config }) => config.workspaceId);
  }
}
