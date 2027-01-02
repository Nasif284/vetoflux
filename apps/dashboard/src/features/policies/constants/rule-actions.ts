import type { BadgeTone } from "../../../shared/ui/badge.tsx";
import type { RuleAction } from "../interfaces/policies.interfaces.ts";

export const RULE_ACTION_LABELS: Record<RuleAction, string> = {
  block: "Block",
  require_approval: "Require approval",
  allow: "Allow",
  log_only: "Log only",
};

export const RULE_ACTION_TONES: Record<RuleAction, BadgeTone> = {
  block: "blocked",
  require_approval: "held",
  allow: "approved",
  log_only: "neutral",
};
