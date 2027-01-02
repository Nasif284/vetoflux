import { z } from "zod";
import { countHiddenCharacters } from "../../tools/index.ts";
import {
  AGENT_MESSAGE_MAX_LENGTH,
  APPROVAL_ROUTE_MAX_LENGTH,
  APPROVAL_ROUTE_MIN_LENGTH,
  APPROVAL_ROUTE_PATTERN,
  MAX_DRAFT_RULES,
  RULE_CONDITION_MAX_BYTES,
  RULE_KEY_MAX_LENGTH,
  RULE_KEY_MIN_LENGTH,
  RULE_KEY_PATTERN,
  RULE_NAME_MAX_LENGTH,
  RULE_NAME_MIN_LENGTH,
} from "../constants/draft-limits.ts";
import type { IPolicyRule, RuleAction } from "../interfaces/policies.interfaces.ts";

const CONTROL_OR_DIRECTION_PATTERN = /[\p{Cc}\p{Cf}]/u;
const textEncoder = new TextEncoder();

export interface IRuleFieldErrors {
  readonly ruleKey?: string;
  readonly name?: string;
  readonly expression?: string;
  readonly approvalRoute?: string;
  readonly agentMessage?: string;
}

const ruleActionSchema = z.enum(["block", "require_approval", "allow", "log_only"]);

const draftRuleBaseSchema = z.object({
  ruleKey: z
    .string()
    .min(RULE_KEY_MIN_LENGTH, "Enter a key (at least 2 characters).")
    .max(RULE_KEY_MAX_LENGTH, "Key must be at most 60 characters.")
    .regex(RULE_KEY_PATTERN, "Use only small letters, numbers and dashes."),
  name: z
    .string()
    .trim()
    .min(RULE_NAME_MIN_LENGTH, "Enter a name.")
    .max(RULE_NAME_MAX_LENGTH, "Name must be at most 100 characters.")
    .refine(
      (value) => !CONTROL_OR_DIRECTION_PATTERN.test(value),
      "Remove control or hidden characters.",
    ),
  expression: z
    .string()
    .refine((value) => value.trim().length > 0, "Enter a condition.")
    .refine(
      (value) => countHiddenCharacters(value) === 0,
      "Remove the hidden character.",
    )
    .refine(
      (value) => textEncoder.encode(value).length <= RULE_CONDITION_MAX_BYTES,
      "Condition must be at most 4,096 bytes.",
    ),
  action: ruleActionSchema,
  approvalRoute: z.string().nullable(),
  agentMessage: z
    .string()
    .max(AGENT_MESSAGE_MAX_LENGTH, "Message must be at most 500 characters.")
    .refine(
      (value) => !CONTROL_OR_DIRECTION_PATTERN.test(value),
      "Remove control or hidden characters.",
    )
    .nullable(),
});

export function validateDraftRule(
  rule: Pick<
    IPolicyRule,
    "ruleKey" | "name" | "expression" | "action" | "approvalRoute" | "agentMessage"
  >,
  duplicateKey: boolean,
): IRuleFieldErrors {
  const errors: {
    ruleKey?: string;
    name?: string;
    expression?: string;
    approvalRoute?: string;
    agentMessage?: string;
  } = {};

  const parsed = draftRuleBaseSchema.safeParse({
    ruleKey: rule.ruleKey,
    name: rule.name,
    expression: rule.expression,
    action: rule.action satisfies RuleAction,
    approvalRoute: rule.approvalRoute,
    agentMessage: rule.agentMessage,
  });

  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && !(field in errors)) {
        errors[field as keyof IRuleFieldErrors] = issue.message;
      }
    }
  }

  if (duplicateKey) {
    errors.ruleKey = "Another rule has this key.";
  }

  if (rule.action === "require_approval") {
    const route = rule.approvalRoute ?? "";
    if (route.length < APPROVAL_ROUTE_MIN_LENGTH) {
      errors.approvalRoute = "Enter an approval route (at least 2 characters).";
    } else if (route.length > APPROVAL_ROUTE_MAX_LENGTH) {
      errors.approvalRoute = "Approval route must be at most 40 characters.";
    } else if (!APPROVAL_ROUTE_PATTERN.test(route)) {
      errors.approvalRoute = "Use only small letters, numbers and dashes.";
    }
  }

  return errors;
}

export function hasRuleErrors(errors: IRuleFieldErrors): boolean {
  return (
    errors.ruleKey !== undefined ||
    errors.name !== undefined ||
    errors.expression !== undefined ||
    errors.approvalRoute !== undefined ||
    errors.agentMessage !== undefined
  );
}

export function isDraftRuleLimitReached(ruleCount: number): boolean {
  return ruleCount >= MAX_DRAFT_RULES;
}

export function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}
