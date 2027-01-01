import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyStatus } from "../../../domain/enums/policy-status.enum.ts";
import type { RuleAction } from "../../../domain/enums/rule-action.enum.ts";

export interface ICreateDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  ip: string | null;
  /** Default: the active version, or no rules when nothing was ever published. */
  fromVersionNo?: number;
}

export interface IPolicyRuleDetail {
  ruleKey: string;
  name: string;
  description: string | null;
  priority: number;
  expression: string;
  action: RuleAction;
  approvalRoute: string | null;
  agentMessage: string | null;
  templateId: string | null;
  isEnabled: boolean;
}

export interface IPolicyVersionDetail {
  id: string;
  versionNo: number;
  status: PolicyStatus;
  version: number;
  basedOnVersionNo: number | null;
  changeNote: string | null;
  validatedAt: Date | null;
  publishedAt: Date | null;
  publishedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** By priority, then key. */
  rules: IPolicyRuleDetail[];
}

export type CreateDraftResult = IPolicyVersionDetail;

export interface ICreateDraft {
  execute(input: ICreateDraftInput): Promise<CreateDraftResult>;
}

export const CREATE_DRAFT = Symbol("CreateDraft");
