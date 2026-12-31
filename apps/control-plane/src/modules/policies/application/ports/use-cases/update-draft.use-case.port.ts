import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import type { IPolicyVersionDetail } from "./create-draft.use-case.port.ts";

export interface IPolicyRuleInput {
  ruleKey: string;
  name: string;
  description?: string;
  priority: number;
  expression: string;
  action: RuleAction;
  approvalRoute?: string;
  agentMessage?: string;
  templateId?: string;
  isEnabled: boolean;
}

export interface IUpdateDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  version: number;
  /** Replaces every rule of the draft. */
  rules: readonly IPolicyRuleInput[];
}

export type UpdateDraftResult = IPolicyVersionDetail;

export interface IUpdateDraft {
  execute(input: IUpdateDraftInput): Promise<UpdateDraftResult>;
}

export const UPDATE_DRAFT = Symbol("UpdateDraft");
