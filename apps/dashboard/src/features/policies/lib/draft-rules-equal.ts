import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";
import { sortRules } from "./sort-rules.ts";

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  return value;
}

function normalizeRule(rule: IPolicyRule): IPolicyRule {
  return {
    ruleKey: rule.ruleKey,
    name: rule.name,
    description: normalizeOptionalText(rule.description),
    priority: rule.priority,
    expression: rule.expression,
    action: rule.action,
    approvalRoute:
      rule.action === "require_approval" ? normalizeOptionalText(rule.approvalRoute) : null,
    agentMessage: normalizeOptionalText(rule.agentMessage),
    templateId: normalizeOptionalText(rule.templateId),
    isEnabled: rule.isEnabled,
  };
}

export function areDraftRulesEqual(
  left: readonly IPolicyRule[],
  right: readonly IPolicyRule[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const sortedLeft = sortRules(left).map(normalizeRule);
  const sortedRight = sortRules(right).map(normalizeRule);

  for (let index = 0; index < sortedLeft.length; index += 1) {
    const a = sortedLeft[index];
    const b = sortedRight[index];
    if (a === undefined || b === undefined) {
      return false;
    }
    if (
      a.ruleKey !== b.ruleKey ||
      a.name !== b.name ||
      a.description !== b.description ||
      a.priority !== b.priority ||
      a.expression !== b.expression ||
      a.action !== b.action ||
      a.approvalRoute !== b.approvalRoute ||
      a.agentMessage !== b.agentMessage ||
      a.templateId !== b.templateId ||
      a.isEnabled !== b.isEnabled
    ) {
      return false;
    }
  }
  return true;
}
