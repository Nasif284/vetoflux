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
import { ENVIRONMENT_OPTIONS } from "../constants/environments.ts";
import { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { isVersionConflict, mapSaveDetailsError } from "../messages/agents.messages.ts";
import {
  type AgentDetailsField,
  type AgentDetailsFormValues,
  agentDetailsSchema,
} from "../validators/agent-details.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface IEditDetailsDialogProps {
  readonly workspaceId: string;
  readonly agent: IAgentSummary;
  readonly onClose: () => void;
}

const FIELD_ORDER: readonly AgentDetailsField[] = ["description", "environment"];

export function EditDetailsDialog({ workspaceId, agent, onClose }: IEditDetailsDialogProps) {
  const formId = useId();
  const updateAgent = useUpdateAgent(workspaceId, agent.id);
  const [banner, setBanner] = useState<IDisplayError | null>(null);
  const savedValues = { description: agent.description, environment: agent.environment };
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<AgentDetailsFormValues>({
    resolver: zodResolver(agentDetailsSchema),
    // Fresh values from the server replace the edited ones after a version conflict.
    values: savedValues,
  });

  function submit(edited: AgentDetailsFormValues): void {
    const changes = {
      ...(edited.description !== agent.description ? { description: edited.description } : {}),
      ...(edited.environment !== agent.environment ? { environment: edited.environment } : {}),
    };
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setBanner(null);
    updateAgent.mutate(
      { version: agent.version, ...changes },
      {
        onSuccess: onClose,
        onError: (error) => {
          const mapped = mapSaveDetailsError(error);
          setBanner(mapped.banner ?? null);
          if (isVersionConflict(error)) {
            reset();
          }
          applyFieldErrors(mapped.fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
            setError(field, { message }, { shouldFocus });
          });
        },
      },
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      isBusy={updateAgent.isPending}
      title="Edit details"
      description="The name can’t be changed, because rules use it."
      showCloseButton
      headerDivider
      centered
      className="max-w-[520px]"
      footer={
        <>
          <Button variant="secondary" disabled={updateAgent.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={updateAgent.isPending}>
            Save details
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
          id={`${formId}-name`}
          label="Name"
          value={agent.name}
          disabled
          help={`Rules use it: agent.name == "${agent.name}"`}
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
      </form>
    </Dialog>
  );
}
