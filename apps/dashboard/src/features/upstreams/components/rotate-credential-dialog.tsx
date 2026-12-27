import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Dialog } from "../../../shared/ui/dialog.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AUTH_TYPE_OPTIONS, AuthTypes } from "../constants/auth-types.ts";
import { PROVIDER_DEFAULTS } from "../constants/providers.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { useRotateUpstreamCredential } from "../hooks/use-rotate-upstream-credential.ts";
import type { UpstreamAuthInput, UpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { authLabel, newCredentialLabels } from "../messages/credential-label.messages.ts";
import { rotationEffect } from "../messages/rotation-effect.messages.ts";
import { mapRotateCredentialError } from "../messages/upstreams.messages.ts";
import {
  type RotateCredentialField,
  type RotateCredentialFormValues,
  rotateCredentialSchema,
} from "../validators/rotate-credential.schema.ts";
import { EMPTY_CREDENTIAL } from "../validators/upstream-fields.schema.ts";
import { CredentialFields } from "./credential-fields.tsx";
import { ErrorBanner } from "./error-banner.tsx";

export interface RotateCredentialDialogProps {
  readonly workspaceId: string;
  readonly upstream: UpstreamSummary;
  readonly onClose: () => void;
}

const FIELD_ORDER: readonly RotateCredentialField[] = [
  "authType",
  "authHeaderName",
  "secret",
  "username",
  "password",
];

function startValues(upstream: UpstreamSummary): RotateCredentialFormValues {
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

export function RotateCredentialDialog({
  workspaceId,
  upstream,
  onClose,
}: RotateCredentialDialogProps) {
  const formId = useId();
  const { run: rotate, isPending } = useRotateUpstreamCredential(workspaceId, upstream.id);
  const [banner, setBanner] = useState<DisplayError | null>(null);
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<RotateCredentialFormValues, unknown, UpstreamAuthInput>({
    resolver: zodResolver(rotateCredentialSchema),
    defaultValues: startValues(upstream),
  });
  const authType = useWatch({ control, name: "authType" });
  const hasCredential = upstream.authType !== AuthTypes.NONE;
  const isProvider = upstream.kind === UpstreamKinds.LLM_PROVIDER;

  function submit(input: UpstreamAuthInput): void {
    setBanner(null);
    rotate(input, {
      onDone: onClose,
      onFailed: (error) => {
        const mapped = mapRotateCredentialError(error, input.authType);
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
      title={
        hasCredential
          ? `Rotate credential for ${upstream.name}`
          : `Add a credential to ${upstream.name}`
      }
      description={
        hasCredential
          ? `${authLabel(upstream.kind, upstream.authType)} · now v${String(upstream.credentialVersion ?? 1)}`
          : "No credential now"
      }
      showCloseButton
      headerDivider
      centered
      className="max-w-[500px]"
      footer={
        <>
          <Button variant="secondary" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isPending}>
            {hasCredential ? "Rotate" : "Add credential"}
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
        {isProvider ? null : (
          <Select
            {...selectProps(register("authType"))}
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
        <p className="text-body text-text-secondary">{rotationEffect(upstream, authType)}</p>
      </form>
    </Dialog>
  );
}
