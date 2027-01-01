import type { IPolicyRuleInput } from "../../src/modules/policies/application/ports/use-cases/update-draft.use-case.port.ts";
import { RuleActions } from "../../src/modules/policies/domain/enums/rule-action.enum.ts";

export function aRuleInput(overrides: Partial<IPolicyRuleInput> = {}): IPolicyRuleInput {
  return {
    ruleKey: "block-drop",
    name: "Block DROP",
    priority: 100,
    expression: 'tool.name == "run_query"',
    action: RuleActions.BLOCK,
    isEnabled: true,
    ...overrides,
  };
}
