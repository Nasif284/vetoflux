import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IUpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface IArchiveUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
}

export type ArchiveUpstreamResult = IUpstreamSummary;

export interface IArchiveUpstream {
  execute(input: IArchiveUpstreamInput): Promise<ArchiveUpstreamResult>;
}

export const ARCHIVE_UPSTREAM = Symbol("ArchiveUpstream");
