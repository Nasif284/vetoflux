import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import {
  type CreateAgentField,
  type CreateAgentFormValues,
  type ICreateAgentInput,
  createAgentSchema,
  ENVIRONMENT_OPTIONS,
  Environments,
  ErrorBanner,
  mapCreateAgentError,
  useCreateAgent,
} from "../../agents/index.ts";
import { StepActions } from "./step-actions.tsx";

export interface ICreateSetupAgentFormProps {
  readonly workspaceId: string;
}

const FIELD_ORDER: readonly CreateAgentField[] = [
  "name",
  "environment",
  "dailyBudgetMicros",
  "maxCallsPerDay",
];

/** Once the agent is saved the step shows it in place of this form, also after a reload. */
export function CreateSetupAgentForm({ workspaceId }: ICreateSetupAgentFormProps) {
  const formId = useId();
  const createAgent = useCreateAgent(workspaceId);
  const [banner, setBanner] = useState<IDisplayError | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateAgentFormValues, unknown, ICreateAgentInput>({
    resolver: zodResolver(createAgentSchema),
    defaultValues: {
      name: "",
      description: "",
      environment: Environments.PRODUCTION,
      dailyBudgetMicros: "",
      maxCallsPerDay: "",
    },
  });

  function submit(input: ICreateAgentInput): void {
    setBanner(null);
    createAgent.mutate(input, {
      onError: (error) => {
        const mapped = mapCreateAgentError(error);
        setBanner(mapped.banner ?? null);
        applyFieldErrors(mapped.fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
          setError(field, { message }, { shouldFocus });
        });
      },
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void handleSubmit(submit)(event);
      }}
      className="flex w-full flex-col gap-24"
    >
      <div className="flex w-full flex-col gap-12">
        <h3 className="text-heading-3 text-text-primary">Agent</h3>
        <div className="flex w-full items-start gap-16">
          <TextField
            {...textFieldProps(register("name"))}
            id={`${formId}-name`}
            label="Agent name"
            autoComplete="off"
            error={errors.name?.message}
          />
          <Select
            {...selectProps(register("environment"))}
            id={`${formId}-environment`}
            label="Environment"
            options={ENVIRONMENT_OPTIONS}
            error={errors.environment?.message}
          />
        </div>
      </div>
      <div className="flex w-full flex-col gap-12">
        <div className="flex w-full flex-col gap-4">
          <h3 className="text-heading-3 text-text-primary">Daily budget</h3>
          <p className="text-small text-text-secondary">
            Applies to model calls routed through Vetoflux. Leave a field empty for no cap.
          </p>
        </div>
        <div className="flex w-full items-start gap-16">
          <TextField
            {...textFieldProps(register("dailyBudgetMicros"))}
            id={`${formId}-daily-budget`}
            label="Daily budget"
            autoComplete="off"
            help="Calls are refused past this"
            error={errors.dailyBudgetMicros?.message}
          />
          <TextField
            {...textFieldProps(register("maxCallsPerDay"))}
            id={`${formId}-calls-per-day`}
            label="Calls per day"
            autoComplete="off"
            help="Optional · tool and model calls"
            error={errors.maxCallsPerDay?.message}
          />
        </div>
      </div>
      <ErrorBanner error={banner} />
      <StepActions>
        <Button type="submit" loading={createAgent.isPending} icon={<IconChevronRight size={16} />}>
          Create agent
        </Button>
      </StepActions>
    </form>
  );
}
