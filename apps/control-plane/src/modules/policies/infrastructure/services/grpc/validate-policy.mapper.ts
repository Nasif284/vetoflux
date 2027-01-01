import { sha256 } from "@vetoflux/crypto";
import {
  PolicyBundle,
  RuleAction as RuleActionMessage,
  RuleProblemCode,
  type PolicyRule as PolicyRuleMessage,
  type RuleProblem as RuleProblemMessage,
  type ValidatePolicyRequest,
  type ValidatePolicyResponse,
} from "@vetoflux/proto/policy";
import type {
  ICompiledBundleContent,
  ICompiledRule,
  IPolicyToValidate,
  IPolicyValidatorAnswer,
  IReportedProblem,
} from "../../../application/ports/services/policy-validator.port.ts";
import type { PolicyRule } from "../../../domain/entities/policy-rule.entity.ts";
import { PolicyWarnings, type PolicyWarning } from "../../../domain/enums/policy-warning.enum.ts";
import { RuleActions, type RuleAction } from "../../../domain/enums/rule-action.enum.ts";
import { RuleProblems, type RuleProblem } from "../../../domain/enums/rule-problem.enum.ts";

const ACTIONS: Readonly<Record<RuleAction, RuleActionMessage>> = {
  [RuleActions.ALLOW]: RuleActionMessage.RULE_ACTION_ALLOW,
  [RuleActions.BLOCK]: RuleActionMessage.RULE_ACTION_BLOCK,
  [RuleActions.REQUIRE_APPROVAL]: RuleActionMessage.RULE_ACTION_REQUIRE_APPROVAL,
  [RuleActions.LOG_ONLY]: RuleActionMessage.RULE_ACTION_LOG_ONLY,
};

const ACTIONS_BY_MESSAGE: ReadonlyMap<RuleActionMessage, RuleAction> = new Map(
  Object.values(RuleActions).map((action) => [ACTIONS[action], action]),
);

const ERRORS: ReadonlyMap<RuleProblemCode, RuleProblem> = new Map<RuleProblemCode, RuleProblem>([
  [RuleProblemCode.RULE_PROBLEM_CODE_SYNTAX, RuleProblems.SYNTAX],
  [RuleProblemCode.RULE_PROBLEM_CODE_UNKNOWN_FIELD, RuleProblems.UNKNOWN_FIELD],
  [RuleProblemCode.RULE_PROBLEM_CODE_UNKNOWN_FUNCTION, RuleProblems.UNKNOWN_FUNCTION],
  [RuleProblemCode.RULE_PROBLEM_CODE_NOT_BOOLEAN, RuleProblems.NOT_BOOLEAN],
  [RuleProblemCode.RULE_PROBLEM_CODE_TOO_COMPLEX, RuleProblems.TOO_COMPLEX],
  [RuleProblemCode.RULE_PROBLEM_CODE_DUPLICATE_KEY, RuleProblems.DUPLICATE_KEY],
  [RuleProblemCode.RULE_PROBLEM_CODE_INVALID_RULE, RuleProblems.INVALID_RULE],
  [RuleProblemCode.RULE_PROBLEM_CODE_BUNDLE_TOO_LARGE, RuleProblems.BUNDLE_TOO_LARGE],
]);

const WARNINGS: ReadonlyMap<RuleProblemCode, PolicyWarning> = new Map<
  RuleProblemCode,
  PolicyWarning
>([
  [RuleProblemCode.RULE_PROBLEM_CODE_UNGUARDED_ARGUMENT, PolicyWarnings.UNGUARDED_ARGUMENT],
  [RuleProblemCode.RULE_PROBLEM_CODE_ALLOW_HAS_NO_EFFECT, PolicyWarnings.ALLOW_HAS_NO_EFFECT],
  [RuleProblemCode.RULE_PROBLEM_CODE_IMPOSSIBLE_VALUE, PolicyWarnings.IMPOSSIBLE_VALUE],
]);

export function toValidatePolicyRequest(policy: IPolicyToValidate): ValidatePolicyRequest {
  return {
    requestId: policy.requestId,
    workspaceId: policy.workspaceId.value,
    policyVersionId: policy.versionId.value,
    policyVersionNo: policy.versionNo.value,
    rules: policy.rules.map(toRuleMessage),
  };
}

export function toValidatorAnswer(response: ValidatePolicyResponse): IPolicyValidatorAnswer {
  const bytes = response.compiledBundle;
  return {
    isValid: response.valid,
    errors: response.errors.map((problem) => toProblem(problem, ERRORS)),
    warnings: response.warnings.map((problem) => toProblem(problem, WARNINGS)),
    bundle: {
      bytes,
      statedHash: response.bundleHash,
      computedHash: sha256(bytes),
      content: contentOf(bytes),
    },
  };
}

function toRuleMessage(rule: PolicyRule): PolicyRuleMessage {
  return {
    key: rule.key.value,
    priority: rule.priority,
    expression: rule.expression.value,
    action: ACTIONS[rule.action],
    approvalRoute: rule.approvalRoute?.value ?? "",
    agentMessage: rule.agentMessage?.value ?? "",
    isEnabled: rule.isEnabled,
  };
}

// Security: leaves the message out, so no text of the policy engine reaches a client or a log.
function toProblem<Code>(
  { ruleKey, code, line, column }: RuleProblemMessage,
  codes: ReadonlyMap<RuleProblemCode, Code>,
): IReportedProblem<Code> {
  return { ruleKey, code: codes.get(code) ?? null, line, column };
}

function toCompiledRule(rule: PolicyRuleMessage): ICompiledRule {
  return {
    key: rule.key,
    priority: rule.priority,
    expression: rule.expression,
    action: ACTIONS_BY_MESSAGE.get(rule.action) ?? null,
    approvalRoute: rule.approvalRoute,
    agentMessage: rule.agentMessage,
    isEnabled: rule.isEnabled,
  };
}

function contentOf(bytes: Uint8Array): ICompiledBundleContent | null {
  try {
    const bundle = PolicyBundle.decode(bytes);
    return {
      formatVersion: bundle.formatVersion,
      workspaceId: bundle.workspaceId,
      policyVersionId: bundle.policyVersionId,
      policyVersionNo: bundle.policyVersionNo,
      rules: bundle.rules.map(toCompiledRule),
    };
  } catch {
    return null;
  }
}
