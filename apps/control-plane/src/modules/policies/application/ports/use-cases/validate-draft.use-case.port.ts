import type { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyWarning } from "../../../domain/enums/policy-warning.enum.ts";

export interface IValidateDraftInput {
  workspaceId: WorkspaceId;
  userId: UserId;
  /** A UUID, sent to the policy engine so both logs can be matched. */
  requestId: string;
}

export interface IDraftWarning {
  code: PolicyWarning;
  /** Null when the warning is about the whole policy. */
  ruleKey: string | null;
  /** From 1, or null when the place is not known. */
  line: number | null;
  column: number | null;
}

export interface IValidateDraftResult {
  versionNo: number;
  /** The edit of the draft that was validated. */
  version: number;
  validatedAt: Date;
  warnings: IDraftWarning[];
}

export interface IValidateDraft {
  execute(input: IValidateDraftInput): Promise<IValidateDraftResult>;
}

export const VALIDATE_DRAFT = Symbol("ValidateDraft");
