import type { IPolicyRule, IRuleTemplate } from "../interfaces/policies.interfaces.ts";

const RULE_KEY_MAX_LENGTH = 64;
const PLACEHOLDER_PATTERN = /\{\{([a-zA-Z0-9_]+)\}\}/g;
const NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;

export type TemplateDraftRule = Omit<IPolicyRule, "priority">;

export type FillRuleTemplateResult =
  | { readonly ok: true; readonly rule: TemplateDraftRule }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>> };

/**
 * Generates a unique ruleKey in the draft by appending -2, -3, ... when the
 * template key is already taken, preserving the 64-character ruleKey limit.
 */
export function allocateTemplateRuleKey(
  baseKey: string,
  existingKeys: ReadonlySet<string>,
): string {
  const normalizedBase = baseKey.slice(0, RULE_KEY_MAX_LENGTH);
  if (!existingKeys.has(normalizedBase)) {
    return normalizedBase;
  }
  for (let suffixNum = 2; suffixNum < 10_000; suffixNum += 1) {
    const suffix = `-${String(suffixNum)}`;
    const prefixMax = RULE_KEY_MAX_LENGTH - suffix.length;
    const candidate = `${normalizedBase.slice(0, prefixMax)}${suffix}`;
    if (!existingKeys.has(candidate)) {
      return candidate;
    }
  }
  return normalizedBase;
}

/**
 * Fills a rule template's placeholders in a single pass. Text values are
 * serialized as JSON string literals so quotes cannot break out of strings,
 * and values containing `{{...}}` are never re-expanded.
 */
export function fillRuleTemplate(
  template: IRuleTemplate,
  rawValues: Readonly<Record<string, string>>,
  existingKeys: ReadonlySet<string>,
): FillRuleTemplateResult {
  const errors: Record<string, string> = {};
  const formattedValues = new Map<string, string>();

  for (const param of template.parameters) {
    const raw = rawValues[param.name] ?? (param.default === null ? "" : String(param.default));
    const trimmed = raw.trim();
    if (trimmed === "") {
      errors[param.name] = "Enter a value.";
      continue;
    }
    if (param.type === "number") {
      if (!NUMBER_PATTERN.test(trimmed) || !Number.isFinite(Number(trimmed))) {
        errors[param.name] = "Enter a valid number.";
        continue;
      }
      formattedValues.set(param.name, String(Number(trimmed)));
      continue;
    }
    formattedValues.set(param.name, JSON.stringify(raw));
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  const expression = template.expressionTemplate.replace(
    PLACEHOLDER_PATTERN,
    (match, name: string) => formattedValues.get(name) ?? match,
  );

  return {
    ok: true,
    rule: {
      ruleKey: allocateTemplateRuleKey(template.key, existingKeys),
      name: template.name,
      description: template.description,
      action: template.defaultAction,
      approvalRoute: null,
      agentMessage: null,
      expression,
      isEnabled: true,
      templateId: template.id,
    },
  };
}
