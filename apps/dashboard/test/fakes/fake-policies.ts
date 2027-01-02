import type { components } from "../../src/shared/api-client/schema.gen.ts";

type DraftWarningResponse = components["schemas"]["DraftWarningResponse"];
type ErrorCode = components["schemas"]["ErrorBody"]["code"];
type ErrorDetail = components["schemas"]["ErrorDetailResponse"];
type PolicyRuleResponse = components["schemas"]["PolicyRuleResponse"];
type PolicyVersionResponse = components["schemas"]["PolicyVersionResponse"];
type PolicyVersionSummaryResponse = components["schemas"]["PolicyVersionSummaryResponse"];
type RuleTemplateResponse = components["schemas"]["RuleTemplateResponse"];

export type PolicyStatus = PolicyVersionResponse["status"];
export type RuleAction = PolicyRuleResponse["action"];
export type TemplateCategory = RuleTemplateResponse["category"];

export const POLICY_STATUSES: readonly PolicyStatus[] = [
  "draft",
  "published",
  "superseded",
  "discarded",
];

export const RULE_ACTIONS: readonly RuleAction[] = [
  "allow",
  "block",
  "require_approval",
  "log_only",
];

export const TEMPLATE_CATEGORIES: readonly TemplateCategory[] = [
  "sql",
  "payments",
  "pii",
  "injection",
  "budget",
  "general",
];

export interface IFakePolicyVersionRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly versionNo: number;
  status: PolicyStatus;
  version: number;
  basedOnVersionNo: number | null;
  changeNote: string | null;
  validatedAt: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  readonly createdAt: string;
  updatedAt: string;
  rules: PolicyRuleResponse[];
}

export interface ISeedPolicyRuleOptions {
  readonly ruleKey: string;
  readonly name?: string;
  readonly description?: string | null;
  readonly priority?: number;
  readonly expression?: string;
  readonly action?: RuleAction;
  readonly approvalRoute?: string | null;
  readonly agentMessage?: string | null;
  readonly templateId?: string | null;
  readonly isEnabled?: boolean;
}

export interface ISeedPolicyVersionOptions {
  readonly workspaceId: string;
  readonly versionNo?: number;
  readonly status?: PolicyStatus;
  readonly version?: number;
  readonly basedOnVersionNo?: number | null;
  readonly changeNote?: string | null;
  readonly validatedAt?: string | null;
  readonly publishedAt?: string | null;
  readonly publishedBy?: string | null;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly rules?: readonly ISeedPolicyRuleOptions[];
}

export interface IFakePolicyFailure {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: readonly ErrorDetail[];
  readonly retryAfterSeconds?: number;
}

export type FakeValidationOutcome =
  | { readonly warnings: readonly DraftWarningResponse[] }
  | IFakePolicyFailure;

const RULE_KEY_PATTERN = /^[a-z0-9-]{2,60}$/;
const APPROVAL_ROUTE_PATTERN = /^[a-z0-9-]{2,40}$/;
const TEMPLATE_ID_PATTERN = /^tpl_[0-9a-f-]{36}$/;
const MAX_EXPRESSION_BYTES = 4096;
const MAX_RULES = 500;
const utf8Encoder = new TextEncoder();

export const DEFAULT_RULE_TEMPLATES: readonly RuleTemplateResponse[] = [
  {
    id: "tpl_00000000-0000-4000-8000-000000000001",
    key: "refund-limit",
    templateVersion: 1,
    category: "payments",
    name: "Require approval above refund limit",
    description: "Holds refunds above a threshold for human approval.",
    expressionTemplate: 'tool.name == "issue_refund" && args.amount > {{limit}}',
    parameters: [{ name: "limit", type: "number", default: 10000 }],
    defaultAction: "require_approval",
  },
  {
    id: "tpl_00000000-0000-4000-8000-000000000002",
    key: "block-payee",
    templateVersion: 1,
    category: "payments",
    name: "Block payments to restricted country",
    description: "Blocks payment tool calls targeting a restricted country code.",
    expressionTemplate: 'tool.name == "send_payment" && args.country == {{country}}',
    parameters: [{ name: "country", type: "text", default: null }],
    defaultAction: "block",
  },
  {
    id: "tpl_00000000-0000-4000-8000-000000000003",
    key: "block-sql-drop",
    templateVersion: 1,
    category: "sql",
    name: "Block destructive SQL",
    description: "Blocks SQL statements containing DROP TABLE.",
    expressionTemplate: 'args.query.contains("DROP TABLE")',
    parameters: [],
    defaultAction: "block",
  },
  {
    id: "tpl_00000000-0000-4000-8000-000000000004",
    key: "block-pii-export",
    templateVersion: 1,
    category: "pii",
    name: "Block PII in external sends",
    description: "Blocks tools that can receive PII when sending externally.",
    expressionTemplate: "tool.labels.can_receive_pii && tool.labels.sends_external",
    parameters: [],
    defaultAction: "block",
  },
  {
    id: "tpl_00000000-0000-4000-8000-000000000005",
    key: "taint-external-send",
    templateVersion: 1,
    category: "injection",
    name: "Block external send in tainted session",
    description: "Blocks external sends when untrusted content was read in the session.",
    expressionTemplate: "session.tainted && tool.labels.sends_external",
    parameters: [],
    defaultAction: "block",
  },
  {
    id: "tpl_00000000-0000-4000-8000-000000000006",
    key: "log-tool-calls",
    templateVersion: 1,
    category: "general",
    name: "Log calls to a named tool",
    description: "Records calls to a specific tool without blocking.",
    expressionTemplate: "tool.name == {{toolName}}",
    parameters: [{ name: "toolName", type: "text", default: null }],
    defaultAction: "log_only",
  },
];

export function sortPolicyRules(rules: readonly PolicyRuleResponse[]): PolicyRuleResponse[] {
  return [...rules].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.ruleKey < b.ruleKey ? -1 : a.ruleKey > b.ruleKey ? 1 : 0;
  });
}

export function toPolicyRuleResponse(rule: ISeedPolicyRuleOptions, index: number): PolicyRuleResponse {
  return {
    ruleKey: rule.ruleKey,
    name: rule.name ?? rule.ruleKey,
    description: rule.description ?? null,
    priority: rule.priority ?? (index + 1) * 10,
    expression: rule.expression ?? "true",
    action: rule.action ?? "block",
    approvalRoute: rule.approvalRoute ?? null,
    agentMessage: rule.agentMessage ?? null,
    templateId: rule.templateId ?? null,
    isEnabled: rule.isEnabled ?? true,
  };
}

export function toPolicyVersionSummaryResponse(
  record: IFakePolicyVersionRecord,
): PolicyVersionSummaryResponse {
  return {
    id: record.id,
    versionNo: record.versionNo,
    status: record.status,
    version: record.version,
    basedOnVersionNo: record.basedOnVersionNo,
    changeNote: record.changeNote,
    validatedAt: record.validatedAt,
    publishedAt: record.publishedAt,
    publishedBy: record.publishedBy,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toPolicyVersionResponse(record: IFakePolicyVersionRecord): PolicyVersionResponse {
  return {
    ...toPolicyVersionSummaryResponse(record),
    rules: sortPolicyRules(record.rules),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

/** Validates PUT /policies/draft rules, returning normalized rules or API validation details. */
export function readUpdateDraftRules(
  rawRules: unknown,
): { readonly rules: PolicyRuleResponse[] } | { readonly details: ErrorDetail[] } {
  if (!Array.isArray(rawRules)) {
    return { details: [{ field: "rules", rule: "isArray" }] };
  }
  if (rawRules.length > MAX_RULES) {
    return { details: [{ field: "rules", rule: "arrayMaxSize" }] };
  }

  const seenKeys = new Set<string>();
  const rules: PolicyRuleResponse[] = [];

  for (let index = 0; index < rawRules.length; index += 1) {
    const item: unknown = rawRules[index];
    const prefix = `rules.${String(index)}`;
    if (!isRecord(item)) {
      return { details: [{ field: prefix, rule: "isObject" }] };
    }

    const ruleKey = item["ruleKey"];
    if (typeof ruleKey !== "string" || !RULE_KEY_PATTERN.test(ruleKey)) {
      return { details: [{ field: `${prefix}.ruleKey`, rule: "pattern" }] };
    }
    if (seenKeys.has(ruleKey)) {
      return { details: [{ field: `${prefix}.ruleKey`, rule: "duplicate_key" }] };
    }
    seenKeys.add(ruleKey);

    const name = item["name"];
    if (typeof name !== "string" || name.length < 1 || name.length > 100) {
      return { details: [{ field: `${prefix}.name`, rule: "length" }] };
    }

    const priority = item["priority"];
    if (
      typeof priority !== "number" ||
      !Number.isInteger(priority) ||
      priority < 0 ||
      priority > 10_000
    ) {
      return { details: [{ field: `${prefix}.priority`, rule: "range" }] };
    }

    const expression = item["expression"];
    if (
      typeof expression !== "string" ||
      expression.length < 1 ||
      utf8Encoder.encode(expression).length > MAX_EXPRESSION_BYTES
    ) {
      return { details: [{ field: `${prefix}.expression`, rule: "length" }] };
    }

    const action = item["action"];
    if (!isOneOf(RULE_ACTIONS, action)) {
      return { details: [{ field: `${prefix}.action`, rule: "isIn" }] };
    }

    const isEnabled = item["isEnabled"];
    if (typeof isEnabled !== "boolean") {
      return { details: [{ field: `${prefix}.isEnabled`, rule: "isBoolean" }] };
    }

    const description = item["description"];
    if (description === null) {
      return { details: [{ field: `${prefix}.description`, rule: "isString" }] };
    }
    if (description !== undefined && (typeof description !== "string" || description.length < 1 || description.length > 1000)) {
      return { details: [{ field: `${prefix}.description`, rule: "length" }] };
    }

    const approvalRoute = item["approvalRoute"];
    if (approvalRoute === null) {
      return { details: [{ field: `${prefix}.approvalRoute`, rule: "isString" }] };
    }
    if (action === "require_approval") {
      if (typeof approvalRoute !== "string" || !APPROVAL_ROUTE_PATTERN.test(approvalRoute)) {
        return { details: [{ field: `${prefix}.approvalRoute`, rule: "pattern" }] };
      }
    } else if (approvalRoute !== undefined) {
      return { details: [{ field: `${prefix}.approvalRoute`, rule: "not_allowed" }] };
    }

    const agentMessage = item["agentMessage"];
    if (agentMessage === null) {
      return { details: [{ field: `${prefix}.agentMessage`, rule: "isString" }] };
    }
    if (agentMessage !== undefined && (typeof agentMessage !== "string" || agentMessage.length < 1 || agentMessage.length > 500)) {
      return { details: [{ field: `${prefix}.agentMessage`, rule: "length" }] };
    }

    const templateId = item["templateId"];
    if (templateId === null) {
      return { details: [{ field: `${prefix}.templateId`, rule: "isString" }] };
    }
    if (templateId !== undefined && (typeof templateId !== "string" || !TEMPLATE_ID_PATTERN.test(templateId))) {
      return { details: [{ field: `${prefix}.templateId`, rule: "pattern" }] };
    }

    rules.push({
      ruleKey,
      name,
      description: description ?? null,
      priority,
      expression,
      action,
      approvalRoute: approvalRoute ?? null,
      agentMessage: agentMessage ?? null,
      templateId: templateId ?? null,
      isEnabled,
    });
  }

  return { rules };
}
