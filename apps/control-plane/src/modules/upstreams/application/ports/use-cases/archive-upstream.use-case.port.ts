import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { UpstreamSummary } from "./add-upstream.use-case.port.ts";

export interface ArchiveUpstreamInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  upstreamId: string;
}

export type ArchiveUpstreamResult = UpstreamSummary;

export interface ArchiveUpstream {
  execute(input: ArchiveUpstreamInput): Promise<ArchiveUpstreamResult>;
}

export const ARCHIVE_UPSTREAM = Symbol("ArchiveUpstream");
