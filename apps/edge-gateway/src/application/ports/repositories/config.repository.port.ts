import type { WorkspaceConfig } from "../../../domain/entities/workspace-config.entity.ts";
import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface IConfigPointer {
  readonly version: ConfigVersion;
  /** SHA-256 of the bundle's bytes, in lower-case hex. */
  readonly bundleHash: string;
}

/** The published config. Every call throws GATEWAY_UNAVAILABLE when the store does not answer. */
export interface IConfigRepository {
  /** Null when nothing is published for the workspace. */
  findCurrent(workspaceId: WorkspaceId): Promise<IConfigPointer | null>;
  /** Null when the bundle is gone. Throws when its bytes do not match the hash or are not valid. */
  findBundle(workspaceId: WorkspaceId, pointer: IConfigPointer): Promise<WorkspaceConfig | null>;
}
