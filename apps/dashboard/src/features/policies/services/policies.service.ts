import type { IHttpClient } from "../../../shared/api-client/http-client.ts";
import type {
  CreateDraftRequest,
  DraftValidationResponse,
  IDraftRuleInput,
  IDraftValidation,
  IPolicyRule,
  IPolicyVersion,
  IPolicyVersionsPageData,
  IPolicyVersionSummary,
  IPublishDraftInput,
  IRuleTemplate,
  IRuleTemplatesPageData,
  ISaveDraftInput,
  PolicyRuleRequest,
  PolicyRuleResponse,
  PolicyVersionResponse,
  PolicyVersionSummaryResponse,
  PolicyVersionSummaryResponsePage,
  PublishDraftRequest,
  RuleTemplateResponse,
  RuleTemplateResponsePage,
  TemplateCategory,
  UpdateDraftRequest,
} from "../interfaces/policies.interfaces.ts";

function toPolicyRule(rule: PolicyRuleResponse): IPolicyRule {
  return {
    ruleKey: rule.ruleKey,
    name: rule.name,
    description: rule.description,
    priority: rule.priority,
    expression: rule.expression,
    action: rule.action,
    approvalRoute: rule.approvalRoute,
    agentMessage: rule.agentMessage,
    templateId: rule.templateId,
    isEnabled: rule.isEnabled,
  };
}

function toPolicyVersionSummary(summary: PolicyVersionSummaryResponse): IPolicyVersionSummary {
  return {
    id: summary.id,
    versionNo: summary.versionNo,
    status: summary.status,
    version: summary.version,
    basedOnVersionNo: summary.basedOnVersionNo,
    changeNote: summary.changeNote,
    validatedAt: summary.validatedAt,
    publishedAt: summary.publishedAt,
    publishedBy: summary.publishedBy,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
  };
}

function toPolicyVersion(version: PolicyVersionResponse): IPolicyVersion {
  return {
    ...toPolicyVersionSummary(version),
    rules: version.rules.map(toPolicyRule),
  };
}

function toRuleTemplate(template: RuleTemplateResponse): IRuleTemplate {
  return {
    id: template.id,
    key: template.key,
    templateVersion: template.templateVersion,
    category: template.category,
    name: template.name,
    description: template.description,
    expressionTemplate: template.expressionTemplate,
    parameters: template.parameters.map((param) => ({
      name: param.name,
      type: param.type,
      default: param.default,
    })),
    defaultAction: template.defaultAction,
  };
}

function nonEmptyOrUndefined(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  return value;
}

/**
 * Maps a draft rule to the PUT payload, omitting null or empty optional fields
 * because GET returns null for empty fields while PUT refuses null.
 */
function toPolicyRuleRequest(rule: IDraftRuleInput): PolicyRuleRequest {
  const description = nonEmptyOrUndefined(rule.description);
  const approvalRoute = nonEmptyOrUndefined(rule.approvalRoute);
  const agentMessage = nonEmptyOrUndefined(rule.agentMessage);
  const templateId = nonEmptyOrUndefined(rule.templateId);

  return {
    ruleKey: rule.ruleKey,
    name: rule.name,
    priority: rule.priority,
    expression: rule.expression,
    action: rule.action,
    isEnabled: rule.isEnabled,
    ...(description !== undefined ? { description } : {}),
    ...(approvalRoute !== undefined ? { approvalRoute } : {}),
    ...(agentMessage !== undefined ? { agentMessage } : {}),
    ...(templateId !== undefined ? { templateId } : {}),
  };
}

export function createPoliciesService(http: IHttpClient) {
  return {
    async getActivePolicy(workspaceId: string, signal?: AbortSignal): Promise<IPolicyVersion> {
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/active`,
        { signal },
      );
      return toPolicyVersion(response);
    },

    async getDraft(workspaceId: string, signal?: AbortSignal): Promise<IPolicyVersion> {
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/draft`,
        { signal },
      );
      return toPolicyVersion(response);
    },

    async createDraft(workspaceId: string, fromVersionNo?: number): Promise<IPolicyVersion> {
      const body: CreateDraftRequest =
        fromVersionNo !== undefined ? { fromVersionNo } : {};
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/draft`,
        { method: "POST", body },
      );
      return toPolicyVersion(response);
    },

    async updateDraft(workspaceId: string, input: ISaveDraftInput): Promise<IPolicyVersion> {
      const body: UpdateDraftRequest = {
        version: input.version,
        rules: input.rules.map(toPolicyRuleRequest),
      };
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/draft`,
        { method: "PUT", body },
      );
      return toPolicyVersion(response);
    },

    async discardDraft(workspaceId: string): Promise<void> {
      await http.request<undefined>(`/api/v1/workspaces/${workspaceId}/policies/draft`, {
        method: "DELETE",
      });
    },

    async validateDraft(workspaceId: string): Promise<IDraftValidation> {
      const response = await http.request<DraftValidationResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/draft/validate`,
        { method: "POST" },
      );
      return {
        versionNo: response.versionNo,
        version: response.version,
        validatedAt: response.validatedAt,
        warnings: response.warnings.map((warning) => ({
          code: warning.code,
          ruleKey: warning.ruleKey,
          line: warning.line,
          column: warning.column,
        })),
      };
    },

    async publishDraft(workspaceId: string, input: IPublishDraftInput): Promise<IPolicyVersion> {
      const body: PublishDraftRequest = {
        version: input.version,
        changeNote: input.changeNote,
      };
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/draft/publish`,
        { method: "POST", body },
      );
      return toPolicyVersion(response);
    },

    async listVersions(
      workspaceId: string,
      page: number,
      limit = 20,
      signal?: AbortSignal,
    ): Promise<IPolicyVersionsPageData> {
      const response = await http.request<PolicyVersionSummaryResponsePage>(
        `/api/v1/workspaces/${workspaceId}/policies/versions?page=${String(page)}&limit=${String(limit)}`,
        { signal },
      );
      return {
        items: response.data.map(toPolicyVersionSummary),
        meta: response.meta,
      };
    },

    async getVersion(
      workspaceId: string,
      versionNo: number,
      signal?: AbortSignal,
    ): Promise<IPolicyVersion> {
      const response = await http.request<PolicyVersionResponse>(
        `/api/v1/workspaces/${workspaceId}/policies/versions/${String(versionNo)}`,
        { signal },
      );
      return toPolicyVersion(response);
    },

    async listRuleTemplates(
      category: TemplateCategory | null,
      page: number,
      limit = 50,
      signal?: AbortSignal,
    ): Promise<IRuleTemplatesPageData> {
      const categoryQuery = category === null ? "" : `&category=${category}`;
      const response = await http.request<RuleTemplateResponsePage>(
        `/api/v1/rule-templates?page=${String(page)}&limit=${String(limit)}${categoryQuery}`,
        { signal },
      );
      return {
        items: response.data.map(toRuleTemplate),
        meta: response.meta,
      };
    },
  };
}

export type PoliciesService = ReturnType<typeof createPoliciesService>;
