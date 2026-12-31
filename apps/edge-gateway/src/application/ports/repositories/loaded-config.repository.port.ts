import type { WorkspaceConfig } from "../../../domain/entities/workspace-config.entity.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface ILoadedConfig {
  readonly config: WorkspaceConfig;
  readonly bundleHash: string;
  /** When the store last confirmed which version is current. */
  readonly confirmedAt: Date;
  /** When a newer bundle first failed to load; null when none did. */
  readonly newerFailedSince: Date | null;
}

/** The configs this process holds. It keeps a limited number: the least recently used one leaves. */
export interface ILoadedConfigRepository {
  /** Counts as a use. */
  find(workspaceId: WorkspaceId): ILoadedConfig | null;
  /** Does not count as a use, so background checks keep no idle workspace in memory. */
  peek(workspaceId: WorkspaceId): ILoadedConfig | null;
  save(loaded: ILoadedConfig): void;
}
