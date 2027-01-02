import { toVisibleString } from "../../tools/index.ts";
import type { IDraftRuleItem } from "../hooks/use-draft-editor.ts";
import type { IDraftWarning, IRuleProblem } from "../interfaces/policies.interfaces.ts";
import { compareRuleOrder } from "./sort-rules.ts";

const RULE_FIELD_PATTERN = /^rules\.(\d+)(?:\.([a-zA-Z0-9_]+))?$/;

const PROBLEM_CODE_MESSAGES: Readonly<Record<string, string>> = {
  syntax: "This is not valid CEL.",
  unknown_field: "This field does not exist.",
  unknown_function: "This function does not exist.",
  not_boolean: "The condition must be true or false.",
  too_complex: "This condition is too complex. Split it into several rules.",
  duplicate_key: "Another rule has this key.",
  invalid_rule: "This rule is not valid.",
  bundle_too_large: "The policy is too large. Remove or shorten rules.",
};

const WARNING_CODE_MESSAGES: Readonly<Record<string, string>> = {
  unguarded_argument:
    "This rule also blocks calls that do not have this argument. Check it with has() first.",
  allow_has_no_effect:
    "This rule changes nothing: a call that no rule stops is allowed anyway.",
  impossible_value: "This comparison can never be true.",
  no_enforcing_rule: "No rule blocks anything.",
  approvals_not_available: "Approvals do not exist yet, so these calls are blocked.",
};

const UNKNOWN_PROBLEM_MESSAGE = "This rule could not be checked.";
const UNKNOWN_WARNING_MESSAGE = "Check this rule before publishing.";

export function getProblemMessage(problem: IRuleProblem): string {
  if (problem.code === "required" && problem.field === "rules") {
    return "Switch on at least one rule.";
  }
  return PROBLEM_CODE_MESSAGES[problem.code] ?? UNKNOWN_PROBLEM_MESSAGE;
}

export function formatProblemWithLocation(problem: IRuleProblem): string {
  const message = getProblemMessage(problem);
  if (problem.line !== null && problem.column !== null) {
    return `Line ${String(problem.line)}, column ${String(problem.column)} · ${message}`;
  }
  if (problem.line !== null) {
    return `Line ${String(problem.line)} · ${message}`;
  }
  if (problem.column !== null) {
    return `Column ${String(problem.column)} · ${message}`;
  }
  return message;
}

export function getWarningMessage(code: string): string {
  return WARNING_CODE_MESSAGES[code] ?? UNKNOWN_WARNING_MESSAGE;
}

export interface IRawValidationDetail {
  readonly field: string;
  readonly rule: string;
  readonly line?: number;
  readonly column?: number;
}

export function mapValidationDetailsToProblems(
  details: readonly IRawValidationDetail[],
  items: readonly IDraftRuleItem[],
): readonly IRuleProblem[] {
  if (details.length === 0) {
    return [
      {
        code: "unknown",
        ruleKey: null,
        field: null,
        line: null,
        column: null,
      },
    ];
  }

  // S4 numbers the rules of the saved draft in this order and counts disabled ones too.
  const orderedItems = [...items].sort((left, right) => compareRuleOrder(left.rule, right.rule));

  return details.map((detail) => {
    const match = RULE_FIELD_PATTERN.exec(detail.field);
    let ruleKey: string | null = null;
    let field: string | null = detail.field === "" ? null : detail.field;

    if (match !== null) {
      const matchedItem = orderedItems[Number(match[1])];
      if (matchedItem !== undefined) {
        ruleKey = matchedItem.rule.ruleKey;
      }
      field = match[2] ?? "expression";
    }

    return {
      code: detail.rule,
      ruleKey,
      field,
      line: detail.line ?? null,
      column: detail.column ?? null,
    };
  });
}

export interface IValidationBannerCopy {
  readonly tone: "blocked" | "held";
  readonly title: string;
  readonly message: string;
  readonly warningCount?: number;
}

export function formatProblemsBanner(
  problems: readonly IRuleProblem[],
): IValidationBannerCopy | null {
  if (problems.length === 0) {
    return null;
  }

  const first = problems[0];
  if (
    problems.length === 1 &&
    first !== undefined &&
    first.code === "required" &&
    first.field === "rules"
  ) {
    return {
      tone: "blocked",
      title: "Switch on at least one rule",
      message: "A policy without an enabled rule can't be published.",
    };
  }

  const title =
    problems.length === 1 ? "1 problem to fix" : `${String(problems.length)} problems to fix`;
  const lines = problems.map((problem) => {
    const msg = getProblemMessage(problem);
    if (problem.ruleKey !== null && problem.ruleKey !== "") {
      return `${toVisibleString(problem.ruleKey)}: ${msg}`;
    }
    return msg;
  });

  return {
    tone: "blocked",
    title,
    message: lines.join("\n"),
  };
}

export function formatWarningsBanner(
  warnings: readonly IDraftWarning[],
): IValidationBannerCopy | null {
  if (warnings.length === 0) {
    return null;
  }

  const approvalRuleKeys: string[] = [];
  let hasApprovalsWarning = false;
  const otherLines: string[] = [];

  for (const warning of warnings) {
    if (warning.code === "approvals_not_available") {
      hasApprovalsWarning = true;
      if (warning.ruleKey !== null && warning.ruleKey !== "") {
        const safeKey = toVisibleString(warning.ruleKey);
        if (!approvalRuleKeys.includes(safeKey)) {
          approvalRuleKeys.push(safeKey);
        }
      }
      continue;
    }

    const msg = getWarningMessage(warning.code);
    const prefixParts: string[] = [];
    if (warning.ruleKey !== null && warning.ruleKey !== "") {
      prefixParts.push(toVisibleString(warning.ruleKey));
    }
    if (warning.line !== null) {
      prefixParts.push(`line ${String(warning.line)}`);
    }
    otherLines.push(prefixParts.length > 0 ? `${prefixParts.join(", ")}: ${msg}` : msg);
  }

  if (hasApprovalsWarning) {
    const approvalMessage = getWarningMessage("approvals_not_available");
    otherLines.push(
      approvalRuleKeys.length > 0
        ? `${approvalRuleKeys.join(", ")}: ${approvalMessage}`
        : approvalMessage,
    );
  }

  const lineCount = otherLines.length;
  const title =
    lineCount === 1
      ? "1 warning. You can publish, but read it first."
      : `${String(lineCount)} warnings. You can publish, but read them first.`;

  return {
    tone: "held",
    title,
    message: otherLines.join("\n"),
    warningCount: lineCount,
  };
}

export function formatRateLimitedMessage(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds === null || retryAfterSeconds <= 0) {
    return "Try again in a moment.";
  }
  if (retryAfterSeconds >= 60) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    return minutes === 1 ? "Try again in 1 minute." : `Try again in ${String(minutes)} minutes.`;
  }
  return retryAfterSeconds === 1
    ? "Try again in 1 second."
    : `Try again in ${String(retryAfterSeconds)} seconds.`;
}
