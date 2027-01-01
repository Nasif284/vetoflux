import { Badge } from "../../../shared/ui/badge.tsx";
import { RULE_ACTION_LABELS, RULE_ACTION_TONES } from "../constants/rule-actions.ts";
import type { RuleAction } from "../interfaces/policies.interfaces.ts";

export interface IRuleActionBadgeProps {
  readonly action: RuleAction;
}

export function RuleActionBadge({ action }: IRuleActionBadgeProps) {
  return <Badge tone={RULE_ACTION_TONES[action]} label={RULE_ACTION_LABELS[action]} showDot={false} />;
}
