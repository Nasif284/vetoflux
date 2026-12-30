import type { WorkspaceConfig } from "../../../domain/entities/workspace-config.entity.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface IGetWorkspaceConfigInput {
  readonly workspaceId: WorkspaceId;
  /** The lowest version the caller accepts; null accepts any. */
  readonly minVersion: ConfigVersion | null;
}

export interface IGetWorkspaceConfig {
  /** Throws GATEWAY_UNAVAILABLE when there is no config that is fresh and new enough. */
  execute(input: IGetWorkspaceConfigInput): Promise<WorkspaceConfig>;
}

export const GET_WORKSPACE_CONFIG = Symbol("GetWorkspaceConfig");
