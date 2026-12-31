import type { PolicyRule as PolicyRuleRow } from "../../../../../generated/prisma/client.ts";
import { PolicyRule } from "../../../domain/entities/policy-rule.entity.ts";
import { RULE_ACTION_VALUES } from "../../../domain/enums/rule-action.enum.ts";
import { oneOf } from "./stored-value.ts";

export const PolicyRuleMapper = {
  toDomain(row: PolicyRuleRow): PolicyRule {
    try {
      return PolicyRule.create({
        id: row.id,
        ruleKey: row.ruleKey,
        name: row.name,
        description: row.description ?? undefined,
        priority: row.priority,
        expression: row.expression,
        action: oneOf(RULE_ACTION_VALUES, row.action, "action"),
        approvalRoute: row.approvalRoute ?? undefined,
        agentMessage: row.agentMessage ?? undefined,
        templateId: row.templateId ?? undefined,
        isEnabled: row.isEnabled,
      });
    } catch (error) {
      throw new Error("A stored policy rule row is not valid.", {
        cause: error,
      });
    }
  },
};
