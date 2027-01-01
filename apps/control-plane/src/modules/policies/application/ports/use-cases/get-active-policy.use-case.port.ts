import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IGetActivePolicyInput {
  workspaceId: WorkspaceId;
  userId: UserId;
}

export type GetActivePolicyResult = IPolicyVersionDetail;

export interface IGetActivePolicy {
  execute(input: IGetActivePolicyInput): Promise<GetActivePolicyResult>;
}

export const GET_ACTIVE_POLICY = Symbol("GetActivePolicy");
