import type { IPageInfo } from "../../../../../shared/domain/value-objects/pagination.value-object.ts";
import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IListPolicyVersionsInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  page?: number;
  limit?: number;
}

export type PolicyVersionSummary = Omit<IPolicyVersionDetail, "rules">;

export interface IListPolicyVersionsResult extends IPageInfo {
  /** Versions in every status, newest first. */
  items: PolicyVersionSummary[];
}

export interface IListPolicyVersions {
  execute(input: IListPolicyVersionsInput): Promise<IListPolicyVersionsResult>;
}

export const LIST_POLICY_VERSIONS = Symbol("ListPolicyVersions");
