import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IPublishDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  requestId: string;
  /** The edit of the draft the person reviewed. */
  version: number;
  changeNote: string;
}

export type PublishDraftResult = IPolicyVersionDetail;

export interface IPublishDraft {
  execute(input: IPublishDraftInput): Promise<PublishDraftResult>;
}

export const PUBLISH_DRAFT = Symbol("PublishDraft");
