import { useWatch } from "react-hook-form";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AUTH_TYPE_OPTIONS, AuthTypes } from "../constants/auth-types.ts";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";
import { credentialLabels, flatCredentialLabels } from "../messages/credential-label.messages.ts";
import { CredentialFields } from "./credential-fields.tsx";
import { FormSection } from "./form-section.tsx";
import type { AddUpstreamForm } from "./upstream-connection-fields.tsx";

export interface IUpstreamCredentialCardProps {
  readonly idPrefix: string;
  readonly kind: UpstreamKind;
  readonly form: AddUpstreamForm;
  readonly layout?: FormLayout;
}

const FLAT_HELP = "Encrypted as soon as you save. Nobody can read it back.";

export function UpstreamCredentialCard({
  idPrefix,
  kind,
  form,
  layout = FormLayouts.CARDS,
}: IUpstreamCredentialCardProps) {
  const {
    control,
    register,
    formState: { errors },
  } = form;
  const chosenAuthType = useWatch({ control, name: "authType" });
  const isProvider = kind === UpstreamKinds.LLM_PROVIDER;
  const isFlat = layout === FormLayouts.FLAT;
  const authType = isProvider ? AuthTypes.BEARER : chosenAuthType;

  // A bearer token has one input, which fits beside the choice.
  const isInline = isFlat && authType === AuthTypes.BEARER;

  function clearCredential(): void {
    form.setValue("secret", "");
    form.setValue("username", "");
    form.setValue("password", "");
  }

  const credentialFields = (
    <CredentialFields
      idPrefix={idPrefix}
      authType={authType}
      labels={isFlat ? flatCredentialLabels(kind, authType) : credentialLabels(kind, authType)}
      help={isFlat ? FLAT_HELP : undefined}
      fields={{
        secret: register("secret"),
        username: register("username"),
        password: register("password"),
      }}
      errors={{
        secret: errors.secret?.message,
        username: errors.username?.message,
        password: errors.password?.message,
      }}
    />
  );

  if (isProvider) {
    return (
      <FormSection
        layout={layout}
        title="3 · API key"
        description="Encrypted as soon as you save. Vetoflux adds it only when it forwards a call."
      >
        {credentialFields}
      </FormSection>
    );
  }

  return (
    <FormSection
      layout={layout}
      title="3 · Credential"
      description="Encrypted as soon as you save. Nobody can read it back, including you."
    >
      <div className="flex w-full items-start gap-16">
        <Select
          {...selectProps(register("authType", { onChange: clearCredential }))}
          id={`${idPrefix}-auth-type`}
          label="Authentication"
          options={AUTH_TYPE_OPTIONS}
          error={errors.authType?.message}
        />
        {authType === AuthTypes.CUSTOM_HEADER ? (
          <TextField
            {...textFieldProps(register("authHeaderName"))}
            id={`${idPrefix}-header-name`}
            label="Header name"
            placeholder="X-Api-Key"
            autoComplete="off"
            error={errors.authHeaderName?.message}
          />
        ) : null}
        {isInline ? credentialFields : null}
      </div>
      {isInline ? null : credentialFields}
    </FormSection>
  );
}
