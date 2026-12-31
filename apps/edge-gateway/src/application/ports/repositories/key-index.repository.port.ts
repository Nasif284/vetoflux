import type { ConfigVersion } from "../../../domain/value-objects/config-version.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

/** Says where to look a key up. It gives no rights: the workspace config decides. */
export interface IKeyIndexEntry {
  readonly workspaceId: WorkspaceId;
  readonly agentId: string;
  /** The config version this entry was published with. */
  readonly configVersion: ConfigVersion;
}

export interface IKeyIndexRepository {
  /** Null when no such key is published. Throws GATEWAY_UNAVAILABLE on any other problem. */
  find(keyHash: Uint8Array): Promise<IKeyIndexEntry | null>;
}
