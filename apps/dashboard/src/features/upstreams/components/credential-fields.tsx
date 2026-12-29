import type { UseFormRegisterReturn } from "react-hook-form";
import { textFieldProps } from "../../../shared/lib/field-props.ts";
import { PasswordField } from "../../../shared/ui/password-field.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AuthTypes } from "../constants/auth-types.ts";
import type { AuthType } from "../interfaces/upstreams.interfaces.ts";
import type { CredentialField } from "../validators/upstream-fields.schema.ts";

export interface ICredentialFieldsProps {
  readonly idPrefix: string;
  readonly authType: AuthType;
  readonly labels: Readonly<Record<CredentialField, string>>;
  readonly fields: Readonly<Record<CredentialField, UseFormRegisterReturn>>;
  readonly errors: Readonly<Partial<Record<CredentialField, string>>>;
  /** Under the last input. */
  readonly help?: string;
}

/** The inputs that hold a credential, for the auth types that have one. */
export function CredentialFields({
  idPrefix,
  authType,
  labels,
  fields,
  errors,
  help,
}: ICredentialFieldsProps) {
  if (authType === AuthTypes.NONE) {
    return null;
  }
  if (authType === AuthTypes.BASIC) {
    return (
      <div className="flex w-full items-start gap-16">
        <TextField
          {...textFieldProps(fields.username)}
          id={`${idPrefix}-username`}
          label={labels.username}
          autoComplete="off"
          error={errors.username}
        />
        <PasswordField
          {...textFieldProps(fields.password)}
          id={`${idPrefix}-password`}
          label={labels.password}
          autoComplete="new-password"
          help={help}
          error={errors.password}
        />
      </div>
    );
  }
  return (
    <PasswordField
      {...textFieldProps(fields.secret)}
      id={`${idPrefix}-credential`}
      label={labels.secret}
      autoComplete="new-password"
      help={help}
      error={errors.secret}
    />
  );
}
