import type {
  ILoadedConfig,
  ILoadedConfigRepository,
} from "../../../src/application/ports/repositories/loaded-config.repository.port.ts";
import type { WorkspaceId } from "../../../src/domain/value-objects/workspace-id.value-object.ts";

export class InMemoryLoadedConfigRepository implements ILoadedConfigRepository {
  readonly findCalls: string[] = [];
  readonly peekCalls: string[] = [];
  readonly #loaded = new Map<string, ILoadedConfig>();

  find(workspaceId: WorkspaceId): ILoadedConfig | null {
    this.findCalls.push(workspaceId.value);
    return this.#loaded.get(workspaceId.value) ?? null;
  }

  peek(workspaceId: WorkspaceId): ILoadedConfig | null {
    this.peekCalls.push(workspaceId.value);
    return this.#loaded.get(workspaceId.value) ?? null;
  }

  save(loaded: ILoadedConfig): void {
    this.#loaded.set(loaded.config.workspaceId.value, loaded);
  }

  /** What is held, without recording a call; for assertions. */
  stored(workspaceId: WorkspaceId): ILoadedConfig | null {
    return this.#loaded.get(workspaceId.value) ?? null;
  }
}
