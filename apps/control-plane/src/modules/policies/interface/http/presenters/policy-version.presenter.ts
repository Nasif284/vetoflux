import type {
  IPolicyRuleDetail,
  IPolicyVersionDetail,
} from "../../../application/ports/use-cases/create-draft.use-case.port.ts";
import { toPublicPolicyVersionId } from "../ids/policy-version-id.ts";
import { toPublicRuleTemplateId } from "../ids/rule-template-id.ts";
import { toPublicUserId } from "../ids/user-id.ts";
import type {
  IPolicyRuleResponse,
  IPolicyVersionResponse,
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

export function toPolicyVersionResponse(detail: IPolicyVersionDetail): IPolicyVersionResponse {
  return {
    id: toPublicPolicyVersionId(detail.id),
    versionNo: detail.versionNo,
    status: detail.status,
    version: detail.version,
    basedOnVersionNo: detail.basedOnVersionNo,
    changeNote: detail.changeNote,
    validatedAt: detail.validatedAt?.toISOString() ?? null,
    publishedAt: detail.publishedAt?.toISOString() ?? null,
    publishedBy: detail.publishedBy === null ? null : toPublicUserId(detail.publishedBy),
    createdAt: detail.createdAt.toISOString(),
    updatedAt: detail.updatedAt.toISOString(),
    rules: detail.rules.map(toPolicyRuleResponse),
  };
}
