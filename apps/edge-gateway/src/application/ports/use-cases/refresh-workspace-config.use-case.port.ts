import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface IRefreshWorkspaceConfigInput {
  readonly workspaceId: WorkspaceId;
  /** The version the caller has heard of; null when it knows none. */
  readonly minVersion: ConfigVersion | null;
  /** True for background checks: a workspace nobody uses is not loaded. */
  readonly onlyIfLoaded: boolean;
}

export interface IRefreshWorkspaceConfig {
  /** Loads the current config if it is new. Throws when that fails; the old config then stays. */
  execute(input: IRefreshWorkspaceConfigInput): Promise<void>;
}

export const REFRESH_WORKSPACE_CONFIG = Symbol("RefreshWorkspaceConfig");
