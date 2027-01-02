import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";

export interface IRuleDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
  readonly switchedOff: readonly string[];
  readonly unchangedCount: number;
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  return value;
}

function areSameRuleContent(left: IPolicyRule, right: IPolicyRule): boolean {
  const leftRoute =
    left.action === "require_approval" ? normalizeOptionalText(left.approvalRoute) : null;
  const rightRoute =
    right.action === "require_approval" ? normalizeOptionalText(right.approvalRoute) : null;

  return (
    left.name === right.name &&
    normalizeOptionalText(left.description) === normalizeOptionalText(right.description) &&
    left.priority === right.priority &&
    left.expression === right.expression &&
    left.action === right.action &&
    leftRoute === rightRoute &&
    normalizeOptionalText(left.agentMessage) === normalizeOptionalText(right.agentMessage) &&
    left.isEnabled === right.isEnabled
  );
}

/**
 * Compares two rule sets by `ruleKey` to classify new, changed, removed, and switched-off rules.
 */
export function comparePolicyRules(
  baseRules: readonly IPolicyRule[],
  nextRules: readonly IPolicyRule[],
): IRuleDiff {
  const baseByKey = new Map<string, IPolicyRule>();
  for (const rule of baseRules) {
    baseByKey.set(rule.ruleKey, rule);
  }

  const nextByKey = new Map<string, IPolicyRule>();
  for (const rule of nextRules) {
    nextByKey.set(rule.ruleKey, rule);
  }

  const added: string[] = [];
  const changed: string[] = [];
  const switchedOff: string[] = [];
  const removed: string[] = [];
  let unchangedCount = 0;

  for (const nextRule of nextRules) {
    const baseRule = baseByKey.get(nextRule.ruleKey);
    if (baseRule === undefined) {
      added.push(nextRule.ruleKey);
      continue;
    }
    if (baseRule.isEnabled && !nextRule.isEnabled) {
      switchedOff.push(nextRule.ruleKey);
      continue;
    }
    if (!areSameRuleContent(baseRule, nextRule)) {
      changed.push(nextRule.ruleKey);
      continue;
    }
    unchangedCount += 1;
  }

  for (const baseRule of baseRules) {
    if (!nextByKey.has(baseRule.ruleKey)) {
      removed.push(baseRule.ruleKey);
    }
  }

  return { added, changed, removed, switchedOff, unchangedCount };
}
