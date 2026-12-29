import { useEffect, useId, useMemo } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { selectProps, textFieldProps } from "../../../shared/lib/field-props.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import { Select } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { AuthTypes } from "../constants/auth-types.ts";
import { REMOTE_TRANSPORT_OPTIONS } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IUpstreamChanges, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { credentialLabels } from "../messages/credential-label.messages.ts";
import {
  isUrlChanged,
  toUpdateUpstreamFormValues,
  type UpdateUpstreamField,
  type UpdateUpstreamFormValues,
  updateUpstreamSchema,
} from "../validators/update-upstream.schema.ts";
import { CredentialFields } from "./credential-fields.tsx";
import { providerText } from "./upstream-read-only-settings.tsx";

export type SettingsFieldErrors = Partial<Record<UpdateUpstreamField, string>>;

export interface IUpstreamSettingsFormProps {
  readonly upstream: IUpstreamSummary;
  readonly isSaving: boolean;
  /** Gets only the settings that differ from the saved ones; may be empty. */
  readonly onSave: (
    changes: IUpstreamChanges,
    showFieldErrors: (fieldErrors: SettingsFieldErrors | undefined) => void,
  ) => void;
}

const FIELD_ORDER: readonly UpdateUpstreamField[] = [
  "transport",
  "baseUrl",
  "secret",
  "username",
  "password",
];
const URL_HELP = "Must start with https://";
const NEW_URL_CREDENTIAL_HELP =
  "Needed again, because the URL changed. Vetoflux never sends a saved credential to a new address.";

function savedUrlHelp({ kind, authType }: IUpstreamSummary): string {
  const needsCredential = authType !== AuthTypes.NONE;
  if (kind !== UpstreamKinds.MCP_REMOTE) {
    return needsCredential ? "Changing it needs the API key again." : URL_HELP;
  }
  return needsCredential
    ? "Changing it needs the credential again, and every tool is held for a new review."
    : "After a change, every tool is held for a new review.";
}

export function UpstreamSettingsForm({ upstream, isSaving, onSave }: IUpstreamSettingsFormProps) {
  const formId = useId();
  const resolver = useMemo(() => zodResolver(updateUpstreamSchema(upstream)), [upstream]);
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors },
  } = useForm<UpdateUpstreamFormValues, unknown, IUpstreamChanges>({
    resolver,
    defaultValues: toUpdateUpstreamFormValues(upstream),
  });
  const typedUrl = useWatch({ control, name: "baseUrl" });
  const urlChanged = isUrlChanged(upstream, typedUrl);
  const isRemoteMcp = upstream.kind === UpstreamKinds.MCP_REMOTE;

  useEffect(() => {
    // Security: a credential typed for one address must not be sent to the next one.
    setValue("secret", "");
    setValue("username", "");
    setValue("password", "");
  }, [typedUrl, setValue]);

  function submit(changes: IUpstreamChanges): void {
    onSave(changes, (fieldErrors) => {
      applyFieldErrors(fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
        setError(field, { message }, { shouldFocus });
      });
    });
  }

  return (
    <Card title="Connection" description="Changes reach the gateway within a few seconds.">
      <form
        noValidate
        onSubmit={(event) => {
          void handleSubmit(submit)(event);
        }}
        className="flex flex-col gap-16"
      >
        <div className="flex w-full items-start gap-16">
          <TextField
            id={`${formId}-name`}
            label="Name"
            value={upstream.name}
            help="The name can’t be changed."
            disabled
          />
          {isRemoteMcp ? (
            <Select
              {...selectProps(register("transport"))}
              id={`${formId}-transport`}
              label="Transport"
              options={REMOTE_TRANSPORT_OPTIONS}
              error={errors.transport?.message}
            />
          ) : (
            <TextField
              id={`${formId}-provider`}
              label="Provider"
              value={providerText(upstream)}
              disabled
            />
          )}
        </div>
        <TextField
          {...textFieldProps(register("baseUrl"))}
          id={`${formId}-url`}
          label={isRemoteMcp ? "Server URL" : "Base URL"}
          autoComplete="off"
          help={urlChanged ? URL_HELP : savedUrlHelp(upstream)}
          error={errors.baseUrl?.message}
        />
        {urlChanged ? (
          <CredentialFields
            idPrefix={formId}
            authType={upstream.authType}
            labels={credentialLabels(upstream.kind, upstream.authType)}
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
            help={NEW_URL_CREDENTIAL_HELP}
          />
        ) : (
          <p className="text-small text-text-tertiary">
            To change the credential or how it is sent, use Rotate credential on the Credential tab.
          </p>
        )}
        {urlChanged && isRemoteMcp ? (
          <Banner
            tone="held"
            title="Every tool will need a new review"
            message="Changing the URL holds every tool of this upstream again. Each one needs a new review."
          />
        ) : null}
        <div className="flex w-full items-center justify-end gap-8">
          <Button
            variant="secondary"
            disabled={isSaving}
            onClick={() => {
              reset(toUpdateUpstreamFormValues(upstream));
            }}
          >
            Discard
          </Button>
          <Button type="submit" loading={isSaving}>
            Save
          </Button>
        </div>
      </form>
    </Card>
  );
}
