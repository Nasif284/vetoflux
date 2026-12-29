import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { ENVIRONMENT_OPTIONS, Environments } from "../constants/environments.ts";
import { useCreateAgent } from "../hooks/use-create-agent.ts";
import type { ICreateAgentInput } from "../interfaces/agents.interfaces.ts";
import { mapCreateAgentError } from "../messages/agents.messages.ts";
import {
  type CreateAgentField,
  type CreateAgentFormValues,
  createAgentSchema,
} from "../validators/create-agent.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface ICreateAgentDialogProps {
  readonly workspaceId: string;
  readonly onClose: () => void;
}

const FIELD_ORDER: readonly CreateAgentField[] = [
  "name",
  "description",
  "environment",
  "dailyBudgetMicros",
  "maxCallsPerDay",
];

export function CreateAgentDialog({ workspaceId, onClose }: ICreateAgentDialogProps) {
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
      onSuccess: onClose,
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
    <Dialog
      open
      onClose={onClose}
      isBusy={createAgent.isPending}
      title="Create agent"
      description="One AI application in your code. You can change limits later on the agent page."
      showCloseButton
      headerDivider
      centered
      className="max-w-[520px]"
      footer={
        <>
          <Button variant="secondary" disabled={createAgent.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={createAgent.isPending}>
            Create agent
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          void handleSubmit(submit)(event);
        }}
        className="flex flex-col gap-16"
      >
        <ErrorBanner error={banner} />
        <TextField
          {...textFieldProps(register("name"))}
          id={`${formId}-name`}
          label="Name"
          autoComplete="off"
          help='Lowercase letters, numbers and dashes. Rules use it: agent.name == "billing-bot"'
          error={errors.name?.message}
        />
        <TextField
          {...textFieldProps(register("description"))}
          id={`${formId}-description`}
          label="Description"
          autoComplete="off"
          help="Optional · up to 500 characters"
          error={errors.description?.message}
        />
        <Select
          {...selectProps(register("environment"))}
          id={`${formId}-environment`}
          label="Environment"
          options={ENVIRONMENT_OPTIONS}
          error={errors.environment?.message}
        />
        <div className="flex w-full items-start gap-16">
          <TextField
            {...textFieldProps(register("dailyBudgetMicros"))}
            id={`${formId}-daily-budget`}
            label="Daily budget (USD)"
            autoComplete="off"
            help="Model calls. Empty = no cap"
            error={errors.dailyBudgetMicros?.message}
          />
          <TextField
            {...textFieldProps(register("maxCallsPerDay"))}
            id={`${formId}-calls-per-day`}
            label="Calls per day"
            autoComplete="off"
            help="Empty = no cap"
            error={errors.maxCallsPerDay?.message}
          />
        </div>
        <p className="text-small text-text-tertiary">
          Starts with 600 calls per minute, and stops after 3 identical calls in 120 seconds. Next,
          create its key on the agent page.
        </p>
      </form>
    </Dialog>
  );
}
