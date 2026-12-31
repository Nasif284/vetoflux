import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IGetDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
}

export type GetDraftResult = IPolicyVersionDetail;

export interface IGetDraft {
  execute(input: IGetDraftInput): Promise<GetDraftResult>;
}

export const GET_DRAFT = Symbol("GetDraft");
