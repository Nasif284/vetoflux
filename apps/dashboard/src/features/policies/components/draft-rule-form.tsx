import { Select, type ISelectOption } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { RULE_ACTION_LABELS } from "../constants/rule-actions.ts";
import type { IPolicyRule, RuleAction } from "../interfaces/policies.interfaces.ts";
import { CelField } from "./cel-field.tsx";

export interface IDraftRuleFormProps {
  readonly rule: IPolicyRule;
  readonly isValidated: boolean;
}

const ACTION_OPTIONS: readonly ISelectOption[] = (
  ["block", "require_approval", "allow", "log_only"] as const satisfies readonly RuleAction[]
).map((action) => ({
  value: action,
  label: RULE_ACTION_LABELS[action],
}));

export function DraftRuleForm({ rule, isValidated }: IDraftRuleFormProps) {
  const fieldPrefix = `rule-${rule.ruleKey}`;

  return (
    <div className="flex w-full flex-col gap-16">
      <div className="grid w-full grid-cols-1 gap-16 md:grid-cols-2">
        <TextField
          id={`${fieldPrefix}-key`}
          label="Key"
          value={rule.ruleKey}
          help="Stays the same across versions"
          disabled
        />
        <TextField id={`${fieldPrefix}-name`} label="Name" value={rule.name} disabled />
      </div>

      <CelField
        id={`${fieldPrefix}-condition`}
        expression={rule.expression}
        isValidated={isValidated}
      />

      <div className="grid w-full grid-cols-1 gap-16 md:grid-cols-2">
        <Select
          id={`${fieldPrefix}-action`}
          label="Action"
          value={rule.action}
          options={ACTION_OPTIONS}
          disabled
        />
        {rule.action === "require_approval" ? (
          <TextField
            id={`${fieldPrefix}-route`}
            label="Approval route"
            value={rule.approvalRoute ?? ""}
            help="Approvals do not exist yet, so these calls are blocked."
            disabled
          />
        ) : null}
      </div>

      <TextField
        id={`${fieldPrefix}-agent-message`}
        label="Message to the agent"
        value={rule.agentMessage ?? ""}
        help="Shown to a blocked agent · up to 500 characters"
        disabled
      />
    </div>
  );
}
