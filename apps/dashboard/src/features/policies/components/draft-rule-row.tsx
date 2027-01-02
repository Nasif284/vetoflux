import { Badge } from "../../../shared/ui/badge.tsx";
import { IconChevronDown } from "../../../shared/ui/icons/chevron-down.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { Switch } from "../../../shared/ui/switch.tsx";
import { toVisibleLine, toVisibleString, UntrustedText } from "../../tools/index.ts";
import type { IPolicyRule } from "../interfaces/policies.interfaces.ts";
import type { IRuleFieldErrors } from "../validators/draft-rule.schema.ts";
import { DraftRuleForm } from "./draft-rule-form.tsx";
import { RuleActionBadge } from "./rule-action-badge.tsx";

export interface IDraftRuleRowProps {
  readonly localId: string;
  readonly rule: IPolicyRule;
  readonly isOpen: boolean;
  readonly isNew: boolean;
  readonly templateKey?: string;
  readonly isValidated: boolean;
  readonly isChecking?: boolean;
  readonly warning?: string;
  readonly canEdit: boolean;
  readonly errors: IRuleFieldErrors;
  readonly onToggle: () => void;
  readonly onChange: (patch: Partial<IPolicyRule>) => void;
  readonly onBlurField: () => void;
  readonly onRemove: () => void;
}

export function DraftRuleRow({
  localId,
  rule,
  isOpen,
  isNew,
  templateKey,
  isValidated,
  isChecking = false,
  warning,
  canEdit,
  errors,
  onToggle,
  onChange,
  onBlurField,
  onRemove,
}: IDraftRuleRowProps) {
  const keyDisplay =
    rule.ruleKey === "" ? (
      <span className="text-text-tertiary">New rule</span>
    ) : (
      <UntrustedText segments={toVisibleLine(rule.ruleKey, { format: "text" })} />
    );

  if (!isOpen) {
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center gap-8 rounded-md border border-border-default bg-bg-raised px-16 py-12 text-left transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary"
      >
        <IconChevronRight size={16} className="shrink-0 text-text-secondary" />
        <span className="shrink-0 font-mono text-mono text-text-primary">{keyDisplay}</span>
        {isNew ? <Badge tone="info" label="New" showDot={false} /> : null}
        <span className="min-w-0 flex-1 truncate text-small text-text-secondary">
          <UntrustedText segments={toVisibleLine(rule.name, { format: "text" })} />
        </span>
        {!rule.isEnabled ? <Badge tone="neutral" label="Off" showDot={false} /> : null}
        <RuleActionBadge action={rule.action} />
        {rule.action === "require_approval" &&
        rule.approvalRoute !== null &&
        rule.approvalRoute !== "" ? (
          <span className="shrink-0 text-small text-text-secondary">
            {`→ ${toVisibleString(rule.approvalRoute)}`}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <div className="flex w-full flex-col gap-16 rounded-md border border-border-strong bg-bg-raised px-20 py-16">
      <div className="flex w-full items-center gap-8">
        <button
          type="button"
          aria-expanded={true}
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-8 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action-primary"
        >
          <IconChevronDown size={16} className="shrink-0 text-text-secondary" />
          <span className="shrink-0 font-mono text-mono text-text-primary">{keyDisplay}</span>
          {isNew ? <Badge tone="info" label="New" showDot={false} /> : null}
          {templateKey !== undefined ? (
            <span className="min-w-0 truncate text-small text-text-tertiary">
              {`started from ${toVisibleString(templateKey)}`}
            </span>
          ) : null}
        </button>
        <div className="flex shrink-0 items-center gap-8">
          <Switch
            checked={rule.isEnabled}
            disabled={!canEdit}
            label={`Enable ${rule.ruleKey === "" ? "new rule" : rule.ruleKey}`}
            onChange={(isEnabled) => {
              onChange({ isEnabled });
            }}
          />
          <span className={`text-body ${canEdit ? "text-text-primary" : "text-text-tertiary"}`}>
            {rule.isEnabled ? "Enabled" : "Off"}
          </span>
        </div>
      </div>

      <DraftRuleForm
        localId={localId}
        rule={rule}
        isNew={isNew}
        isValidated={isValidated}
        isChecking={isChecking}
        warning={warning}
        canEdit={canEdit}
        errors={errors}
        onChange={onChange}
        onBlurField={onBlurField}
        onRemove={onRemove}
      />
    </div>
  );
}
