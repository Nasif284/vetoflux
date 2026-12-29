import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { textFieldProps } from "../../../shared/lib/field-props.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Radio } from "../../../shared/ui/radio.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { KEY_MODE_OPTIONS, KeyModes } from "../constants/key-modes.ts";
import { useCreateAgentKey } from "../hooks/use-create-agent-key.ts";
import type { ICreateAgentKeyInput, ICreatedAgentKey } from "../interfaces/agents.interfaces.ts";
import { mapCreateKeyError } from "../messages/agents.messages.ts";
import {
  type CreateKeyField,
  type CreateKeyFormValues,
  createKeySchema,
  keyExpiryBounds,
} from "../validators/create-key.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";

export interface ICreateKeyDialogProps {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly onClose: () => void;
  readonly onCreated: (createdKey: ICreatedAgentKey) => void;
}

const FIELD_ORDER: readonly CreateKeyField[] = ["mode", "expiresAt"];

export function CreateKeyDialog({
  workspaceId,
  agentId,
  agentName,
  onClose,
  onCreated,
}: ICreateKeyDialogProps) {
  const formId = useId();
  const { createKey, isPending } = useCreateAgentKey(workspaceId, agentId);
  const [banner, setBanner] = useState<IDisplayError | null>(null);
  const [answerLost, setAnswerLost] = useState(false);
  const [expiryBounds] = useState(keyExpiryBounds);
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateKeyFormValues, unknown, ICreateAgentKeyInput>({
    resolver: zodResolver(createKeySchema),
    defaultValues: { mode: KeyModes.LIVE, expiresAt: "" },
  });

  function submit(input: ICreateAgentKeyInput): void {
    setBanner(null);
    createKey(input, {
      onCreated,
      onFailed: (error) => {
        if (isLostAnswer(error)) {
          setAnswerLost(true);
          return;
        }
        const mapped = mapCreateKeyError(error);
        setBanner(mapped.banner ?? null);
        applyFieldErrors(mapped.fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
          setError(field, { message }, { shouldFocus });
        });
      },
    });
  }

  function close(): void {
    // Closing now would throw away a key that is shown only once.
    if (!isPending) {
      onClose();
    }
  }

  return (
    <Dialog
      open
      onClose={close}
      title={`Create a key for ${agentName}`}
      description="An agent can have two active keys at a time."
      showCloseButton
      headerDivider
      centered
      footer={
        answerLost ? (
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="secondary" disabled={isPending} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form={formId} loading={isPending}>
              Create key
            </Button>
          </>
        )
      }
    >
      {answerLost ? (
        <Banner
          tone="held"
          title="We lost the answer"
          message="A key may exist that nobody has seen. If a new key is in the list, revoke it."
        />
      ) : (
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            void handleSubmit(submit)(event);
          }}
          className="flex flex-col gap-16"
        >
          <ErrorBanner error={banner} />
          <Controller
            control={control}
            name="mode"
            render={({ field }) => (
              <fieldset className="flex flex-col gap-8">
                <legend className="mb-16 text-small-medium text-text-primary">Mode</legend>
                {KEY_MODE_OPTIONS.map((option) => (
                  <Radio
                    key={option.value}
                    id={`${formId}-mode-${option.value}`}
                    name={`${formId}-mode`}
                    value={option.value}
                    label={option.label}
                    checked={field.value === option.value}
                    onChange={() => {
                      field.onChange(option.value);
                    }}
                  />
                ))}
                {errors.mode?.message !== undefined ? (
                  <p role="alert" className="text-small text-status-blocked">
                    {errors.mode.message}
                  </p>
                ) : null}
              </fieldset>
            )}
          />
          <TextField
            {...textFieldProps(register("expiresAt"))}
            id={`${formId}-expires`}
            type="date"
            label="Expires on"
            min={expiryBounds.min}
            max={expiryBounds.max}
            help="Optional · up to 365 days from today. Empty = never expires"
            error={errors.expiresAt?.message}
          />
        </form>
      )}
    </Dialog>
  );
}
