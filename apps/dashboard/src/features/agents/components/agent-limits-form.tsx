import { useId, useMemo } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { textFieldProps } from "../../../shared/lib/field-props.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import type { IAgentLimits, IAgentSummary } from "../interfaces/agents.interfaces.ts";
import {
  type AgentLimitsField,
  type AgentLimitsFormValues,
  agentLimitsSchema,
  toAgentLimitsFormValues,
} from "../validators/agent-limits.schema.ts";

export type LimitsFieldErrors = Partial<Record<AgentLimitsField, string>>;

export interface IAgentLimitsFormProps {
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly isSaving: boolean;
  /** Gets only the limits that differ from the saved ones; may be empty. */
  readonly onSave: (
    changes: Partial<IAgentLimits>,
    showFieldErrors: (fieldErrors: LimitsFieldErrors | undefined) => void,
  ) => void;
}

interface ILimitInput {
  readonly field: AgentLimitsField;
  readonly label: string;
  readonly help: string;
}

interface ILimitGroup {
  readonly title: string;
  readonly inputs: readonly ILimitInput[];
}

const LIMIT_GROUPS: readonly ILimitGroup[] = [
  {
    title: "MONEY · MODEL CALLS THROUGH VETOFLUX",
    inputs: [
      {
        field: "dailyBudgetMicros",
        label: "Daily budget (USD)",
        help: "Model calls are refused past this. Empty = no daily cap",
      },
      {
        field: "sessionBudgetMicros",
        label: "Session budget (USD)",
        help: "Per conversation (x-vetoflux-session). Empty = no cap",
      },
    ],
  },
  {
    title: "CALLS",
    inputs: [
      {
        field: "maxCallsPerDay",
        label: "Calls per day",
        help: "Resets at midnight, workspace time zone. Empty = no cap",
      },
      {
        field: "maxCallsPerMinute",
        label: "Calls per minute",
        help: "Gateway rate limit · past it, calls get VF_RATE_LIMITED",
      },
    ],
  },
  {
    title: "LOOP BREAKER",
    inputs: [
      {
        field: "maxIdenticalCalls",
        label: "Identical calls allowed",
        help: "2 to 20 · the next one gets VF_LOOP_DETECTED",
      },
      { field: "loopWindowSeconds", label: "Within (seconds)", help: "10 to 3600" },
    ],
  },
];

const FIELD_ORDER = LIMIT_GROUPS.flatMap((group) => group.inputs.map((input) => input.field));

function changedLimits(saved: IAgentLimits, edited: IAgentLimits): Partial<IAgentLimits> {
  return Object.fromEntries(
    FIELD_ORDER.filter((field) => edited[field] !== saved[field]).map((field) => [
      field,
      edited[field],
    ]),
  );
}

export function AgentLimitsForm({ agent, canEdit, isSaving, onSave }: IAgentLimitsFormProps) {
  const formId = useId();
  const resolver = useMemo(() => zodResolver(agentLimitsSchema(agent)), [agent]);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<AgentLimitsFormValues, unknown, IAgentLimits>({
    resolver,
    defaultValues: toAgentLimitsFormValues(agent),
  });

  function submit(edited: IAgentLimits): void {
    onSave(changedLimits(agent, edited), (fieldErrors) => {
      applyFieldErrors(fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
        setError(field, { message }, { shouldFocus });
      });
    });
  }

  return (
    <Card
      title="Limits"
      description="The gateway enforces these on every call from this agent, once a change has reached it."
    >
      <form
        noValidate
        onSubmit={(event) => {
          void handleSubmit(submit)(event);
        }}
        className="flex flex-col gap-16"
      >
        {LIMIT_GROUPS.map((group) => (
          <div
            key={group.title}
            role="group"
            aria-label={group.title}
            className="flex flex-col gap-16"
          >
            <p aria-hidden="true" className="font-mono text-label text-text-tertiary">
              {group.title}
            </p>
            <div className="flex w-full items-start gap-16">
              {group.inputs.map((input) => (
                <TextField
                  key={input.field}
                  {...textFieldProps(register(input.field))}
                  id={`${formId}-${input.field}`}
                  label={input.label}
                  help={input.help}
                  autoComplete="off"
                  disabled={!canEdit}
                  error={errors[input.field]?.message}
                />
              ))}
            </div>
          </div>
        ))}
        {canEdit ? (
          <div className="flex w-full items-center justify-end gap-8">
            <Button
              variant="secondary"
              disabled={isSaving}
              onClick={() => {
                reset(toAgentLimitsFormValues(agent));
              }}
            >
              Discard
            </Button>
            <Button type="submit" loading={isSaving}>
              Save limits
            </Button>
          </div>
        ) : null}
      </form>
    </Card>
  );
}
