import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { GrantableUpstreamKind } from "../../../domain/enums/grantable-upstream-kind.enum.ts";
import type { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";

export interface IGrantableUpstream {
  kind: GrantableUpstreamKind;
  name: string;
}

export interface IGrantableUpstreamRepository {
  lockForGrant(
    workspaceId: WorkspaceId,
    upstreamId: UpstreamId,
  ): Promise<IGrantableUpstream | null>;
}
