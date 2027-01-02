import type { components } from "../../../shared/api-client/schema.gen.ts";

export type CreateDraftRequest = components["schemas"]["CreateDraftRequest"];
export type UpdateDraftRequest = components["schemas"]["UpdateDraftRequest"];
export type PolicyRuleRequest = components["schemas"]["PolicyRuleRequest"];
export type PublishDraftRequest = components["schemas"]["PublishDraftRequest"];
export type PolicyVersionResponse = components["schemas"]["PolicyVersionResponse"];
export type PolicyRuleResponse = components["schemas"]["PolicyRuleResponse"];
export type PolicyVersionSummaryResponse = components["schemas"]["PolicyVersionSummaryResponse"];
export type PolicyVersionSummaryResponsePage =
  components["schemas"]["PolicyVersionSummaryResponsePage"];
export type DraftValidationResponse = components["schemas"]["DraftValidationResponse"];
export type DraftWarningResponse = components["schemas"]["DraftWarningResponse"];
export type RuleTemplateResponse = components["schemas"]["RuleTemplateResponse"];
export type RuleTemplateParameterResponse = components["schemas"]["RuleTemplateParameterResponse"];
export type RuleTemplateResponsePage = components["schemas"]["RuleTemplateResponsePage"];
export type PageMeta = components["schemas"]["PageMeta"];

export type PolicyStatus = PolicyVersionResponse["status"];
export type RuleAction = PolicyRuleResponse["action"];
export type TemplateCategory = RuleTemplateResponse["category"];
export type TemplateParameterType = RuleTemplateParameterResponse["type"];
export type ValidationWarningCode = DraftWarningResponse["code"];

export interface IPolicyRule {
  readonly ruleKey: string;
  readonly name: string;
  readonly description: string | null;
  readonly priority: number;
  readonly expression: string;
  readonly action: RuleAction;
  readonly approvalRoute: string | null;
  readonly agentMessage: string | null;
  readonly templateId: string | null;
  readonly isEnabled: boolean;
}

export interface IPolicyVersionSummary {
  readonly id: string;
  readonly versionNo: number;
  readonly status: PolicyStatus;
  readonly version: number;
  readonly basedOnVersionNo: number | null;
  readonly changeNote: string | null;
  readonly validatedAt: string | null;
  readonly publishedAt: string | null;
  readonly publishedBy: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface IPolicyVersion extends IPolicyVersionSummary {
  readonly rules: readonly IPolicyRule[];
}

export interface IPolicyVersionsPageData {
  readonly items: readonly IPolicyVersionSummary[];
  readonly meta: PageMeta;
}

export interface IDraftWarning {
  readonly code: ValidationWarningCode;
  readonly ruleKey: string | null;
  readonly line: number | null;
  readonly column: number | null;
}

export interface IDraftValidation {
  readonly versionNo: number;
  readonly version: number;
  readonly validatedAt: string;
  readonly warnings: readonly IDraftWarning[];
}

export interface IRuleTemplateParameter {
  readonly name: string;
  readonly type: TemplateParameterType;
  readonly default: string | number | null;
}

export interface IRuleTemplate {
  readonly id: string;
  readonly key: string;
  readonly templateVersion: number;
  readonly category: TemplateCategory;
  readonly name: string;
  readonly description: string;
  readonly expressionTemplate: string;
  readonly parameters: readonly IRuleTemplateParameter[];
  readonly defaultAction: RuleAction;
}

export interface IRuleTemplatesPageData {
  readonly items: readonly IRuleTemplate[];
  readonly meta: PageMeta;
}

export interface IDraftRuleInput {
  readonly ruleKey: string;
  readonly name: string;
  readonly description?: string | null;
  readonly priority: number;
  readonly expression: string;
  readonly action: RuleAction;
  readonly approvalRoute?: string | null;
  readonly agentMessage?: string | null;
  readonly templateId?: string | null;
  readonly isEnabled: boolean;
}

export interface ISaveDraftInput {
  readonly version: number;
  readonly rules: readonly IDraftRuleInput[];
}

export interface IPublishDraftInput {
  readonly version: number;
  readonly changeNote: string;
}

export type SaveStatusState =
  | { readonly kind: "saved" }
  | { readonly kind: "unfinished"; readonly ruleKey: string }
  | { readonly kind: "saving" }
  | { readonly kind: "error"; readonly reason: "network" | "too_large" | "forbidden" | "unknown" }
  | { readonly kind: "conflict" }
  | { readonly kind: "gone" };

export interface IRuleProblem {
  readonly code: string;
  readonly ruleKey: string | null;
  readonly field: string | null;
  readonly line: number | null;
  readonly column: number | null;
}

export type ValidationStatusState =
  | { readonly kind: "unchecked" }
  | { readonly kind: "checking" }
  | { readonly kind: "valid_reloaded"; readonly validatedAt: string }
  | {
      readonly kind: "valid";
      readonly version: number;
      readonly validatedAt: string;
      readonly warnings: readonly IDraftWarning[];
    }
  | { readonly kind: "invalid"; readonly problems: readonly IRuleProblem[] }
  | { readonly kind: "rate_limited"; readonly retryAfterSeconds: number | null }
  | { readonly kind: "forbidden" }
  | { readonly kind: "unavailable" };
