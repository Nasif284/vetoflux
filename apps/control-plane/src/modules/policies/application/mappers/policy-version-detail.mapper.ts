import type { PolicyRule } from "../../domain/entities/policy-rule.entity.ts";
import type { PolicyVersion } from "../../domain/entities/policy-version.entity.ts";
import type { RuleSet } from "../../domain/services/rule-set.ts";
import type {
  IPolicyRuleDetail,
  IPolicyVersionDetail,
} from "../ports/use-cases/create-draft.use-case.port.ts";

function toPolicyRuleDetail(rule: PolicyRule): IPolicyRuleDetail {
  return {
    ruleKey: rule.key.value,
    name: rule.name,
    description: rule.description,
    priority: rule.priority,
    expression: rule.expression.value,
    action: rule.action,
    approvalRoute: rule.approvalRoute?.value ?? null,
    agentMessage: rule.agentMessage?.value ?? null,
    templateId: rule.templateId?.value ?? null,
    isEnabled: rule.isEnabled,
  };
}

export function toPolicyVersionDetail(
  version: PolicyVersion,
  { rules }: RuleSet,
): IPolicyVersionDetail {
  return {
    id: version.id.value,
    versionNo: version.versionNo.value,
    status: version.status,
    version: version.version,
    basedOnVersionNo: version.basedOn?.versionNo.value ?? null,
    changeNote: version.changeNote?.value ?? null,
    validatedAt: version.validatedAt,
    publishedAt: version.publishedAt,
    publishedBy: version.publishedBy?.value ?? null,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
    rules: rules.map(toPolicyRuleDetail),
  };
}
