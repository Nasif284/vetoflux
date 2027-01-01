import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IGetPolicyVersionInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  versionNo: number;
}

export type GetPolicyVersionResult = IPolicyVersionDetail;

export interface IGetPolicyVersion {
  execute(input: IGetPolicyVersionInput): Promise<GetPolicyVersionResult>;
}

export const GET_POLICY_VERSION = Symbol("GetPolicyVersion");
