import type { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { PolicyRule } from "../../../domain/entities/policy-rule.entity.ts";
import type { RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import type { PolicyWarning } from "../../../domain/enums/policy-warning.enum.ts";
import type { RuleProblem } from "../../../domain/enums/rule-problem.enum.ts";
import type { PolicyVersionId } from "../../../domain/value-objects/policy-version-id.value-object.ts";
import type { PolicyVersionNo } from "../../../domain/value-objects/policy-version-no.value-object.ts";

export interface IPolicyToValidate {
  /** A UUID. */
  requestId: string;
  workspaceId: WorkspaceId;
  versionId: PolicyVersionId;
  versionNo: PolicyVersionNo;
  /** Enabled rules only. */
  rules: readonly PolicyRule[];
}

export interface IReportedProblem<Code> {
  /** Empty when the problem is about the whole policy. */
  ruleKey: string;
  /** Null for a code S4 does not know. */
  code: Code | null;
  /** From 1; 0 when the policy engine does not know the place. */
  line: number;
  column: number;
}

export interface ICompiledRule {
  key: string;
  priority: number;
  expression: string;
  /** Null for an action S4 does not know. */
  action: RuleAction | null;
  /** Empty when the rule has none. */
  approvalRoute: string;
  /** Empty when the rule has none. */
  agentMessage: string;
  isEnabled: boolean;
}

export interface ICompiledBundleContent {
  formatVersion: number;
  workspaceId: string;
  policyVersionId: string;
  policyVersionNo: number;
  rules: readonly ICompiledRule[];
}

export interface IPolicyValidatorAnswer {
  isValid: boolean;
  errors: readonly IReportedProblem<RuleProblem>[];
  warnings: readonly IReportedProblem<PolicyWarning>[];
  bundle: {
    bytes: Uint8Array;
    /** As the policy engine says. */
    statedHash: Uint8Array;
    /** SHA-256 of the bytes, computed by S4. */
    computedHash: Uint8Array;
    /** Null when the bytes cannot be read as a bundle. */
    content: ICompiledBundleContent | null;
  };
}

export interface IPolicyValidator {
  /** Passes on what the policy engine answered, unchecked; throws when there is no answer. */
  validate(policy: IPolicyToValidate): Promise<IPolicyValidatorAnswer>;
}
