import type { Upstream } from "../../../domain/entities/upstream.entity.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import type { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";

export interface ICredentialOpener {
  /** Null when the upstream needs no credential; throws GATEWAY_UNAVAILABLE when it cannot open. */
  open(workspaceId: WorkspaceId, upstream: Upstream): Promise<UpstreamCredential | null>;
}
