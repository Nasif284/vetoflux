import type { IPage } from "../../../../../shared/interface/http/responses/api-response.ts";
import type {
  IPolicyRuleDetail,
  IPolicyVersionDetail,
} from "../../../application/ports/use-cases/create-draft.use-case.port.ts";
import type {
  IListPolicyVersionsResult,
  PolicyVersionSummary,
} from "../../../application/ports/use-cases/list-policy-versions.use-case.port.ts";
import { toPublicPolicyVersionId } from "../ids/policy-version-id.ts";
import { toPublicRuleTemplateId } from "../ids/rule-template-id.ts";
import { toPublicUserId } from "../ids/user-id.ts";
import type {
  IPolicyRuleResponse,
  IPolicyVersionResponse,
  IPolicyVersionSummaryResponse,
} from "../schemas/policy-version.response.ts";

function toPolicyRuleResponse(rule: IPolicyRuleDetail): IPolicyRuleResponse {
  return {
    ruleKey: rule.ruleKey,
    name: rule.name,
    description: rule.description,
    priority: rule.priority,
    expression: rule.expression,
    action: rule.action,
    approvalRoute: rule.approvalRoute,
    agentMessage: rule.agentMessage,
    templateId: rule.templateId === null ? null : toPublicRuleTemplateId(rule.templateId),
    isEnabled: rule.isEnabled,
  };
}

function toPolicyVersionSummaryResponse(
  summary: PolicyVersionSummary,
): IPolicyVersionSummaryResponse {
  return {
    id: toPublicPolicyVersionId(summary.id),
    versionNo: summary.versionNo,
    status: summary.status,
    version: summary.version,
    basedOnVersionNo: summary.basedOnVersionNo,
    changeNote: summary.changeNote,
    validatedAt: summary.validatedAt?.toISOString() ?? null,
    publishedAt: summary.publishedAt?.toISOString() ?? null,
    publishedBy: summary.publishedBy === null ? null : toPublicUserId(summary.publishedBy),
    createdAt: summary.createdAt.toISOString(),
    updatedAt: summary.updatedAt.toISOString(),
  };
}

export function toPolicyVersionResponse(detail: IPolicyVersionDetail): IPolicyVersionResponse {
  return {
    ...toPolicyVersionSummaryResponse(detail),
    rules: detail.rules.map(toPolicyRuleResponse),
  };
}

export function toPolicyVersionPage(
  result: IListPolicyVersionsResult,
): IPage<IPolicyVersionSummaryResponse> {
  return {
    data: result.items.map(toPolicyVersionSummaryResponse),
    meta: {
      page: result.page,
      limit: result.limit,
      totalItems: result.totalItems,
      totalPages: result.totalPages,
    },
  };
}
