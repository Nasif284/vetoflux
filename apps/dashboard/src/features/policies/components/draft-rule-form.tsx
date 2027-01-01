import { Button } from "../../../shared/ui/button.tsx";
import { Select, type ISelectOption } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { RULE_ACTION_LABELS } from "../constants/rule-actions.ts";
import type { IPolicyRule, RuleAction } from "../interfaces/policies.interfaces.ts";
import type { IRuleFieldErrors } from "../validators/draft-rule.schema.ts";
import { CelField } from "./cel-field.tsx";

export interface IDraftRuleFormProps {
  readonly localId: string;
  readonly rule: IPolicyRule;
  readonly isNew: boolean;
  readonly isValidated: boolean;
  readonly isChecking?: boolean;
  readonly warning?: string;
  readonly canEdit: boolean;
  readonly errors: IRuleFieldErrors;
  readonly onChange: (patch: Partial<IPolicyRule>) => void;
  readonly onBlurField: () => void;
  readonly onRemove: () => void;
}

const ACTION_OPTIONS: readonly ISelectOption[] = (
  ["block", "require_approval", "allow", "log_only"] as const satisfies readonly RuleAction[]
).map((action) => ({
  value: action,
  label: RULE_ACTION_LABELS[action],
}));

export function DraftRuleForm({
  localId,
  rule,
  isNew,
  isValidated,
  isChecking = false,
  warning,
  canEdit,
  errors,
  onChange,
  onBlurField,
  onRemove,
}: IDraftRuleFormProps) {
  const fieldPrefix = `rule-${localId}`;
  const isKeyEditable = canEdit && isNew;

  return (
    <div className="flex w-full flex-col gap-16">
      <div className="grid w-full grid-cols-1 gap-16 md:grid-cols-2">
        <TextField
          id={`${fieldPrefix}-key`}
          label="Key"
          value={rule.ruleKey}
          help={
            isNew
              ? "Small letters, numbers and dashes. It can't change once published."
              : "Stays the same across versions"
          }
          error={errors.ruleKey}
          disabled={!isKeyEditable}
          onChange={(event) => {
            onChange({ ruleKey: event.target.value });
          }}
          onBlur={onBlurField}
        />
        <TextField
          id={`${fieldPrefix}-name`}
          label="Name"
          value={rule.name}
          error={errors.name}
          disabled={!canEdit}
          onChange={(event) => {
            onChange({ name: event.target.value });
          }}
          onBlur={onBlurField}
        />
      </div>

      <CelField
        id={`${fieldPrefix}-condition`}
        expression={rule.expression}
        isValidated={isValidated}
        isChecking={isChecking}
        warning={warning}
        canEdit={canEdit}
        error={errors.expression}
        onChange={(expression) => {
          onChange({ expression });
        }}
        onBlur={onBlurField}
      />

      <div className="grid w-full grid-cols-1 gap-16 md:grid-cols-2">
        <Select
          id={`${fieldPrefix}-action`}
          label="Action"
          value={rule.action}
          options={ACTION_OPTIONS}
          disabled={!canEdit}
          onChange={(event) => {
            onChange({ action: event.target.value as RuleAction });
          }}
        />
        {rule.action === "require_approval" ? (
          <TextField
            id={`${fieldPrefix}-route`}
            label="Approval route"
            value={rule.approvalRoute ?? ""}
            help="Approvals do not exist yet, so these calls are blocked."
            error={errors.approvalRoute}
            disabled={!canEdit}
            onChange={(event) => {
              onChange({ approvalRoute: event.target.value });
            }}
            onBlur={onBlurField}
          />
        ) : null}
      </div>

      <TextField
        id={`${fieldPrefix}-agent-message`}
        label="Message to the agent"
        value={rule.agentMessage ?? ""}
        help="Shown to a blocked agent · up to 500 characters"
        error={errors.agentMessage}
        disabled={!canEdit}
        onChange={(event) => {
          onChange({ agentMessage: event.target.value === "" ? null : event.target.value });
        }}
        onBlur={onBlurField}
      />

      {canEdit ? (
        <div className="flex w-full items-center justify-start">
          <Button variant="ghost" size="sm" onClick={onRemove}>
            Remove rule
          </Button>
        </div>
      ) : null}
    </div>
  );
}
