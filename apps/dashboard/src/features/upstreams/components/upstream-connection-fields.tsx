import type { UseFormReturn } from "react-hook-form";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Card } from "../../../shared/ui/card.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { PROVIDER_DEFAULTS, PROVIDER_OPTIONS } from "../constants/providers.ts";
import { LOCAL_TRANSPORT_OPTIONS, REMOTE_TRANSPORT_OPTIONS } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { AddUpstreamInput, UpstreamKind } from "../interfaces/upstreams.interfaces.ts";
import type { AddUpstreamFormValues } from "../validators/add-upstream.schema.ts";

export type AddUpstreamForm = UseFormReturn<AddUpstreamFormValues, unknown, AddUpstreamInput>;

export interface UpstreamConnectionFieldsProps {
  readonly idPrefix: string;
  readonly kind: UpstreamKind;
  readonly form: AddUpstreamForm;
}

const NAME_HELP = "Lowercase letters, numbers, - and _. It can’t be changed later.";
const LOCAL_NAME_HELP =
  "Lowercase letters, numbers, - and _. The wrapper passes this name when it starts. It can’t be changed later.";
const URL_HELP = "Must start with https://";

export function UpstreamConnectionFields({ idPrefix, kind, form }: UpstreamConnectionFieldsProps) {
  const {
    register,
    resetField,
    setValue,
    formState: { errors },
  } = form;

  const nameField = (
    <TextField
      {...textFieldProps(register("name"))}
      id={`${idPrefix}-name`}
      label="Name"
      autoComplete="off"
      help={kind === UpstreamKinds.MCP_LOCAL ? LOCAL_NAME_HELP : NAME_HELP}
      error={errors.name?.message}
    />
  );
  const urlField = (
    <TextField
      {...textFieldProps(register("baseUrl"))}
      id={`${idPrefix}-url`}
      label={kind === UpstreamKinds.LLM_PROVIDER ? "Base URL" : "Server URL"}
      autoComplete="off"
      help={URL_HELP}
      error={errors.baseUrl?.message}
    />
  );

  if (kind === UpstreamKinds.LLM_PROVIDER) {
    const provider = register("provider", {
      onChange: () => {
        // Security: a key typed for one provider is never sent to another.
        resetField("secret", { defaultValue: "" });
        setValue("baseUrl", PROVIDER_DEFAULTS[form.getValues("provider")].baseUrl);
      },
    });
    return (
      <Card title="2 · Provider">
        <div className="flex w-full items-start gap-16">
          <Select
            {...selectProps(provider)}
            id={`${idPrefix}-provider`}
            label="Provider"
            options={PROVIDER_OPTIONS}
            error={errors.provider?.message}
          />
          {nameField}
        </div>
        {urlField}
      </Card>
    );
  }

  return (
    <Card title="2 · Connection">
      {nameField}
      {kind === UpstreamKinds.MCP_LOCAL ? (
        <Select
          id={`${idPrefix}-local-transport`}
          label="Transport"
          options={LOCAL_TRANSPORT_OPTIONS}
        />
      ) : (
        <div className="flex w-full items-start gap-16">
          <Select
            {...selectProps(register("transport"))}
            id={`${idPrefix}-transport`}
            label="Transport"
            options={REMOTE_TRANSPORT_OPTIONS}
            error={errors.transport?.message}
          />
          {urlField}
        </div>
      )}
    </Card>
  );
}
