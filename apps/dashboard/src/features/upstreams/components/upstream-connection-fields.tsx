import type { UseFormReturn } from "react-hook-form";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { IconGlobe } from "../../../shared/ui/icons/globe.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import { PROVIDER_DEFAULTS, PROVIDER_OPTIONS } from "../constants/providers.ts";
import { LOCAL_TRANSPORT_OPTIONS, REMOTE_TRANSPORT_OPTIONS } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IAddUpstreamInput, UpstreamKind } from "../interfaces/upstreams.interfaces.ts";
import type { AddUpstreamFormValues } from "../validators/add-upstream.schema.ts";
import { FormSection } from "./form-section.tsx";

export type AddUpstreamForm = UseFormReturn<AddUpstreamFormValues, unknown, IAddUpstreamInput>;

export interface IUpstreamConnectionFieldsProps {
  readonly idPrefix: string;
  readonly kind: UpstreamKind;
  readonly form: AddUpstreamForm;
  readonly layout?: FormLayout;
}

const NAME_HELP = "Lowercase letters, numbers, - and _. It can’t be changed later.";
const LOCAL_NAME_HELP =
  "Lowercase letters, numbers, - and _. The wrapper passes this name when it starts. It can’t be changed later.";
const URL_HELP = "Must start with https://";

export function UpstreamConnectionFields({
  idPrefix,
  kind,
  form,
  layout = FormLayouts.CARDS,
}: IUpstreamConnectionFieldsProps) {
  const {
    register,
    resetField,
    setValue,
    formState: { errors },
  } = form;

  const isFlat = layout === FormLayouts.FLAT;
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
      icon={isFlat ? <IconGlobe size={16} /> : undefined}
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
      <FormSection layout={layout} title="2 · Provider" flatTitle="Provider">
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
      </FormSection>
    );
  }

  const isLocal = kind === UpstreamKinds.MCP_LOCAL;
  const transportField = isLocal ? (
    <Select
      id={`${idPrefix}-local-transport`}
      label="Transport"
      options={LOCAL_TRANSPORT_OPTIONS}
    />
  ) : (
    <Select
      {...selectProps(register("transport"))}
      id={`${idPrefix}-transport`}
      label="Transport"
      options={REMOTE_TRANSPORT_OPTIONS}
      error={errors.transport?.message}
    />
  );

  if (isFlat) {
    return (
      <FormSection layout={layout} title="2 · Connection" flatTitle="Server">
        <div className="flex w-full items-start gap-16">
          {nameField}
          {transportField}
        </div>
        {isLocal ? null : urlField}
      </FormSection>
    );
  }

  return (
    <FormSection layout={layout} title="2 · Connection">
      {nameField}
      {isLocal ? (
        transportField
      ) : (
        <div className="flex w-full items-start gap-16">
          {transportField}
          {urlField}
        </div>
      )}
    </FormSection>
  );
}
