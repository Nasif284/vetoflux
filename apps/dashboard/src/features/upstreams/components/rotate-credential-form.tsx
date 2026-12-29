import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AUTH_TYPE_OPTIONS, AuthTypes } from "../constants/auth-types.ts";
import { PROVIDER_DEFAULTS } from "../constants/providers.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IUpstreamAuthInput, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { visibleAddress } from "../lib/visible-address.ts";
import { newCredentialLabels } from "../messages/credential-label.messages.ts";
import { rotationEffect } from "../messages/rotation-effect.messages.ts";
import {
  type RotateCredentialField,
  type RotateCredentialFormValues,
  rotateCredentialSchema,
} from "../validators/rotate-credential.schema.ts";
import { EMPTY_CREDENTIAL } from "../validators/upstream-fields.schema.ts";
import { CredentialFields } from "./credential-fields.tsx";

export type RotateFieldErrors = Partial<Record<RotateCredentialField, string>>;

export interface IRotateCredentialFormProps {
  /** The id of the `form` element, for a submit button outside it; also prefixes the inputs. */
  readonly formId: string;
  readonly upstream: IUpstreamSummary;
  readonly onSubmit: (
    auth: IUpstreamAuthInput,
    showFieldErrors: (fieldErrors: RotateFieldErrors | undefined) => void,
  ) => void;
}

const FIELD_ORDER: readonly RotateCredentialField[] = [
  "authType",
  "authHeaderName",
  "secret",
  "username",
  "password",
];

function startValues(upstream: IUpstreamSummary): RotateCredentialFormValues {
  const saved = {
    ...EMPTY_CREDENTIAL,
    authType: upstream.authType,
    authHeaderName: upstream.authHeaderName ?? "",
  };
  if (upstream.authType !== AuthTypes.NONE) {
    return saved;
  }
  if (upstream.provider === null) {
    return { ...saved, authType: AuthTypes.BEARER };
  }
  const { authType, authHeaderName = "" } = PROVIDER_DEFAULTS[upstream.provider];
  return { ...saved, authType, authHeaderName };
}

export function RotateCredentialForm({ formId, upstream, onSubmit }: IRotateCredentialFormProps) {
  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<RotateCredentialFormValues, unknown, IUpstreamAuthInput>({
    resolver: zodResolver(rotateCredentialSchema),
    defaultValues: startValues(upstream),
  });
  const authType = useWatch({ control, name: "authType" });
  const isProvider = upstream.kind === UpstreamKinds.LLM_PROVIDER;

  function clearCredential(): void {
    setValue("secret", "");
    setValue("username", "");
    setValue("password", "");
  }

  function submit(auth: IUpstreamAuthInput): void {
    onSubmit(auth, (fieldErrors) => {
      applyFieldErrors(fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
        setError(field, { message }, { shouldFocus });
      });
    });
  }

  return (
    <form
      id={formId}
      noValidate
      onSubmit={(event) => {
        void handleSubmit(submit)(event);
      }}
      className="flex flex-col gap-16"
    >
      {isProvider ? null : (
        <Select
          {...selectProps(register("authType", { onChange: clearCredential }))}
          id={`${formId}-auth-type`}
          label="Authentication"
          options={AUTH_TYPE_OPTIONS}
          error={errors.authType?.message}
        />
      )}
      {!isProvider && authType === AuthTypes.CUSTOM_HEADER ? (
        <TextField
          {...textFieldProps(register("authHeaderName"))}
          id={`${formId}-header-name`}
          label="Header name"
          placeholder="X-Api-Key"
          autoComplete="off"
          error={errors.authHeaderName?.message}
        />
      ) : null}
      <CredentialFields
        idPrefix={formId}
        authType={authType}
        labels={newCredentialLabels(upstream.kind, authType)}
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
        help="Saved without a test."
      />
      {upstream.baseUrl !== null && authType !== AuthTypes.NONE ? (
        <p className="text-body wrap-anywhere text-text-secondary">
          {`Vetoflux sends it to ${visibleAddress(upstream.baseUrl)}`}
        </p>
      ) : null}
      <p className="text-body text-text-secondary">{rotationEffect(upstream, authType)}</p>
    </form>
  );
}
