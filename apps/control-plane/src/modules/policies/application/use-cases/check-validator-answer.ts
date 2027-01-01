import type { DomainError, IErrorDetail } from "@vetoflux/errors";
import type { PolicyRule } from "../../domain/entities/policy-rule.entity.ts";
import type { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import {
  PolicyAnswerProblems,
  type PolicyAnswerProblem,
} from "../../domain/enums/policy-answer-problem.enum.ts";
import { RuleProblems, type RuleProblem } from "../../domain/enums/rule-problem.enum.ts";
import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import type { RuleSet } from "../../domain/services/rule-set.ts";
import { CompiledPolicy } from "../../domain/value-objects/compiled-policy.value-object.ts";
import type {
  ICompiledBundleContent,
  ICompiledRule,
  IPolicyValidatorAnswer,
  IReportedProblem,
} from "../ports/services/policy-validator.port.ts";
import type { IDraftWarning } from "../ports/use-cases/validate-draft.use-case.port.ts";

const BUNDLE_FORMAT_VERSION = 1;

export interface IAskedDraft {
  draft: PolicyVersion;
  rules: RuleSet;
}

export interface ICheckedAnswer {
  policy: CompiledPolicy;
  warnings: IDraftWarning[];
}

/** Throws unless S2 found the rules valid and its bundle holds exactly the draft that was asked. */
export function checkValidatorAnswer(
  asked: IAskedDraft,
  { isValid, errors, warnings, bundle }: IPolicyValidatorAnswer,
): ICheckedAnswer {
  const places = placesOfEnabledRules(asked.rules);
  const checkedWarnings = warnings.map((warning) => toWarning(warning, places));
  const details = errors.map((error) => toDetail(error, places));
  if (!isValid) {
    throw details.length === 0
      ? distrust(PolicyAnswerProblems.INVALID_WITHOUT_ERRORS)
      : PoliciesErrors.rulesRefused(details);
  }
  if (details.length > 0) {
    throw distrust(PolicyAnswerProblems.VALID_WITH_ERRORS);
  }
  const policy = CompiledPolicy.create(bundle.bytes, bundle.statedHash);
  // Security: S1 trusts this hash, so it must be the hash of the bytes that arrived here.
  if (!hasSameBytes(policy.hash, bundle.computedHash)) {
    throw distrust(PolicyAnswerProblems.BUNDLE_HASH);
  }
  if (bundle.content === null) {
    throw distrust(PolicyAnswerProblems.BUNDLE_UNREADABLE);
  }
  // Security: another draft's bundle, or a changed rule, would publish what nobody reviewed here.
  if (!belongsTo(asked, bundle.content)) {
    throw distrust(PolicyAnswerProblems.BUNDLE_FOREIGN);
  }
  return { policy, warnings: checkedWarnings };
}

function distrust(problem: PolicyAnswerProblem): DomainError {
  return PoliciesErrors.policyAnswerInvalid(problem);
}

/** Disabled rules count too, so a place is the one the client sees in its draft. */
function placesOfEnabledRules({ rules }: RuleSet): Map<string, number> {
  return new Map(
    rules.flatMap((rule, index) => (rule.isEnabled ? [[rule.key.value, index] as const] : [])),
  );
}

function toDetail(
  { ruleKey, code, line, column }: IReportedProblem<RuleProblem>,
  places: ReadonlyMap<string, number>,
): IErrorDetail {
  if (code === null) {
    throw distrust(PolicyAnswerProblems.UNKNOWN_CODE);
  }
  if (ruleKey === "" && code === RuleProblems.BUNDLE_TOO_LARGE) {
    return { field: "rules", rule: code };
  }
  const place = places.get(ruleKey);
  if (place === undefined) {
    throw distrust(PolicyAnswerProblems.UNKNOWN_RULE);
  }
  return {
    field: `rules.${String(place)}.expression`,
    rule: code,
    ...(line === 0 ? {} : { line }),
    ...(column === 0 ? {} : { column }),
  };
}

function toWarning(
  { ruleKey, code, line, column }: IPolicyValidatorAnswer["warnings"][number],
  places: ReadonlyMap<string, number>,
): IDraftWarning {
  // Security: an unknown warning stops the draft, so nobody publishes without having seen it.
  if (code === null) {
    throw distrust(PolicyAnswerProblems.UNKNOWN_CODE);
  }
  if (!places.has(ruleKey)) {
    throw distrust(PolicyAnswerProblems.UNKNOWN_RULE);
  }
  return {
    code,
    ruleKey,
    line: line === 0 ? null : line,
    column: column === 0 ? null : column,
  };
}

function hasSameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function belongsTo({ draft, rules }: IAskedDraft, content: ICompiledBundleContent): boolean {
  const enabled = rules.rules.filter((rule) => rule.isEnabled);
  const compiled = new Map(content.rules.map((rule) => [rule.key, rule]));
  return (
    content.formatVersion === BUNDLE_FORMAT_VERSION &&
    content.workspaceId === draft.workspaceId.value &&
    content.policyVersionId === draft.id.value &&
    content.policyVersionNo === draft.versionNo.value &&
    content.rules.length === enabled.length &&
    enabled.every((rule) => isSameRule(rule, compiled.get(rule.key.value)))
  );
}

function isSameRule(rule: PolicyRule, compiled: ICompiledRule | undefined): boolean {
  return (
    compiled !== undefined &&
    compiled.priority === rule.priority &&
    compiled.expression === rule.expression.value &&
    compiled.action === rule.action &&
    compiled.approvalRoute === (rule.approvalRoute?.value ?? "") &&
    compiled.agentMessage === (rule.agentMessage?.value ?? "") &&
    compiled.isEnabled
  );
}
