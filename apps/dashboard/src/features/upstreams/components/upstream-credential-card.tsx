import { useWatch } from "react-hook-form";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Card } from "../../../shared/ui/card.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AUTH_TYPE_OPTIONS, AuthTypes } from "../constants/auth-types.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";
import { credentialLabels } from "../messages/credential-label.messages.ts";
import { CredentialFields } from "./credential-fields.tsx";
import type { AddUpstreamForm } from "./upstream-connection-fields.tsx";

export interface UpstreamCredentialCardProps {
  readonly idPrefix: string;
  readonly kind: UpstreamKind;
  readonly form: AddUpstreamForm;
}

export function UpstreamCredentialCard({ idPrefix, kind, form }: UpstreamCredentialCardProps) {
  const {
    control,
    register,
    formState: { errors },
  } = form;
  const chosenAuthType = useWatch({ control, name: "authType" });
  const isProvider = kind === UpstreamKinds.LLM_PROVIDER;
  const authType = isProvider ? AuthTypes.BEARER : chosenAuthType;

  function clearCredential(): void {
    form.setValue("secret", "");
    form.setValue("username", "");
    form.setValue("password", "");
  }

  const credentialFields = (
    <CredentialFields
      idPrefix={idPrefix}
      authType={authType}
      labels={credentialLabels(kind, authType)}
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
      <Card
        title="3 · API key"
        description="Encrypted as soon as you save. Vetoflux adds it only when it forwards a call."
      >
        {credentialFields}
      </Card>
    );
  }

  return (
    <Card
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
      </div>
      {credentialFields}
    </Card>
  );
}
