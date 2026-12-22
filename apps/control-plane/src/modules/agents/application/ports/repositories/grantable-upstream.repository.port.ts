import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { GrantableUpstreamKind } from "../../../domain/enums/grantable-upstream-kind.enum.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface GrantableUpstream {
  kind: GrantableUpstreamKind;
  name: string;
}

export interface GrantableUpstreamRepository {
  lockForGrant(workspaceId: WorkspaceId, upstreamId: UpstreamId): Promise<GrantableUpstream | null>;
}
