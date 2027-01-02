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

function areSameRuleFields(left: IPolicyRule, right: IPolicyRule): boolean {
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
    normalizeOptionalText(left.agentMessage) === normalizeOptionalText(right.agentMessage)
  );
}

function areSameRuleContent(left: IPolicyRule, right: IPolicyRule): boolean {
  return areSameRuleFields(left, right) && left.isEnabled === right.isEnabled;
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
      if (!areSameRuleFields(baseRule, nextRule)) {
        changed.push(nextRule.ruleKey);
      }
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

export interface IDetailedDiffLine {
  readonly key: string;
  readonly kind: "added" | "removed";
  readonly text: string;
}

export interface IDetailedRuleDiff {
  readonly lines: readonly IDetailedDiffLine[];
  readonly unchangedCount: number;
}

function formatRuleActionSummary(rule: IPolicyRule): string {
  switch (rule.action) {
    case "block":
      return "block";
    case "allow":
      return "allow";
    case "log_only":
      return "log only";
    case "require_approval": {
      const route = normalizeOptionalText(rule.approvalRoute);
      return route !== null ? `require approval → ${route}` : "require approval";
    }
  }
}

function formatRuleLineText(rule: IPolicyRule): string {
  return `${rule.ruleKey} · ${formatRuleActionSummary(rule)} · ${rule.expression}`;
}

function formatSwitch(rule: IPolicyRule): string {
  return rule.isEnabled ? "switched on" : "switched off";
}

/** What `rule` has where `other` has something else, for the parts a rule line does not show. */
function formatOtherDifferences(rule: IPolicyRule, other: IPolicyRule): readonly string[] {
  const parts: string[] = [];
  if (rule.name !== other.name) {
    parts.push(`name: ${rule.name}`);
  }
  if (normalizeOptionalText(rule.description) !== normalizeOptionalText(other.description)) {
    parts.push(`description: ${normalizeOptionalText(rule.description) ?? "none"}`);
  }
  if (rule.priority !== other.priority) {
    parts.push(`priority: ${String(rule.priority)}`);
  }
  if (normalizeOptionalText(rule.agentMessage) !== normalizeOptionalText(other.agentMessage)) {
    parts.push(`message: ${normalizeOptionalText(rule.agentMessage) ?? "none"}`);
  }
  if (rule.isEnabled !== other.isEnabled) {
    parts.push(formatSwitch(rule));
  }
  return parts;
}

function formatChangedLine(rule: IPolicyRule, other: IPolicyRule): string {
  const isSameLine = formatRuleLineText(rule) === formatRuleLineText(other);
  const start = isSameLine ? rule.ruleKey : formatRuleLineText(rule);
  return [start, ...formatOtherDifferences(rule, other)].join(" · ");
}

export function buildDetailedRuleDiff(
  fromRules: readonly IPolicyRule[],
  toRules: readonly IPolicyRule[],
): IDetailedRuleDiff {
  const fromByKey = new Map(fromRules.map((rule) => [rule.ruleKey, rule]));
  const toByKey = new Map(toRules.map((rule) => [rule.ruleKey, rule]));

  const lines: IDetailedDiffLine[] = [];
  let unchangedCount = 0;

  for (const fromRule of fromRules) {
    const toRule = toByKey.get(fromRule.ruleKey);
    if (toRule === undefined) {
      lines.push({
        key: `removed:${fromRule.ruleKey}`,
        kind: "removed",
        text: formatRuleLineText(fromRule),
      });
      continue;
    }

    if (areSameRuleContent(fromRule, toRule)) {
      unchangedCount += 1;
      continue;
    }

    lines.push({
      key: `changed-from:${fromRule.ruleKey}`,
      kind: "removed",
      text: formatChangedLine(fromRule, toRule),
    });
    lines.push({
      key: `changed-to:${toRule.ruleKey}`,
      kind: "added",
      text: formatChangedLine(toRule, fromRule),
    });
  }

  for (const toRule of toRules) {
    if (!fromByKey.has(toRule.ruleKey)) {
      lines.push({
        key: `added:${toRule.ruleKey}`,
        kind: "added",
        text: formatRuleLineText(toRule),
      });
    }
  }

  return { lines, unchangedCount };
}
