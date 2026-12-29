import { useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { createIdempotencyKeyTracker } from "../../../shared/lib/idempotency-key.ts";
import { slugFromName } from "../../../shared/lib/slug-from-name.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { IconGlobe } from "../../../shared/ui/icons/globe.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { Select, type ISelectOption } from "../../../shared/ui/select.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { useCreateWorkspace } from "../hooks/use-create-workspace.ts";
import type { IWorkspaceDetail } from "../interfaces/workspaces.interfaces.ts";
import { mapCreateWorkspaceError } from "../messages/workspaces.messages.ts";
import {
  createWorkspaceSchema,
  type CreateWorkspaceValues,
} from "../validators/create-workspace.schema.ts";

export interface ICreateWorkspaceFormProps {
  readonly onCreated: (workspace: IWorkspaceDetail) => void;
  readonly onCancel?: () => void;
}

function getTimeZoneOptions(): {
  readonly options: readonly ISelectOption[];
  readonly defaultZone: string;
} {
  const supported = Intl.supportedValuesOf("timeZone");
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const defaultZone = supported.includes(browserZone) ? browserZone : "UTC";
  const zones = supported.includes(defaultZone) ? supported : [defaultZone, ...supported];
  const options = zones.map((zone) => ({ value: zone, label: zone }));
  return { options, defaultZone };
}

export function CreateWorkspaceForm({ onCreated, onCancel }: ICreateWorkspaceFormProps) {
  const { options: timeZoneOptions, defaultZone } = useMemo(() => getTimeZoneOptions(), []);
  const slugEditedRef = useRef(false);
  const idempotencyTrackerRef = useRef(createIdempotencyKeyTracker());

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<CreateWorkspaceValues>({
    resolver: zodResolver(createWorkspaceSchema),
    defaultValues: {
      name: "",
      slug: "",
      timeZone: defaultZone,
    },
  });

  const [slugValue, setSlugValue] = useState("");
  const mutation = useCreateWorkspace((workspace) => {
    idempotencyTrackerRef.current.reset();
    onCreated(workspace);
  });

  const slugPreview = slugValue.trim().length > 0 ? slugValue.trim() : "acme-pay";
  const originHost = typeof window !== "undefined" ? window.location.host : "app.vetoflux.dev";

  const errorDisplay = mutation.isError ? mapCreateWorkspaceError(mutation.error) : null;
  const bannerError = errorDisplay?.kind === "banner" ? errorDisplay.error : null;

  function submitValues(values: CreateWorkspaceValues): void {
    if (isSubmitting || mutation.isPending) {
      return;
    }
    const idempotencyKey = idempotencyTrackerRef.current.keyFor({
      name: values.name.trim(),
      slug: values.slug,
      timeZone: values.timeZone,
    });
    mutation.mutate(
      { input: values, idempotencyKey },
      {
        onError: (err) => {
          const mapped = mapCreateWorkspaceError(err);
          if (mapped.kind === "field") {
            setError(mapped.field, { message: mapped.message });
            setFocus(mapped.field);
          }
        },
      },
    );
  }

  const nameField = register("name");
  const slugField = register("slug");
  const timeZoneField = register("timeZone");

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(submitValues)(event);
      }}
      noValidate
      className="flex flex-col gap-24"
    >
      <div className="flex flex-col gap-8">
        <h1 className="text-heading-1 text-text-primary">Create your workspace</h1>
        <p className="text-body text-text-secondary">
          A workspace holds your agents, upstreams, rules and audit log. Everyone you invite works in
          it with one role.
        </p>
      </div>

      {bannerError !== null ? (
        <Banner tone={bannerError.tone} title={bannerError.title} message={bannerError.message} />
      ) : null}

      <TextField
        id="workspace-name"
        label="Workspace name"
        placeholder="Acme Pay"
        name={nameField.name}
        inputRef={nameField.ref}
        onChange={(event) => {
          void nameField.onChange(event);
          if (!slugEditedRef.current) {
            const derived = slugFromName(event.target.value);
            setValue("slug", derived, { shouldValidate: false });
            setSlugValue(derived);
          }
        }}
        onBlur={(event) => {
          void nameField.onBlur(event);
        }}
        error={errors.name?.message}
      />

      <TextField
        id="workspace-slug"
        label="Workspace URL"
        placeholder="acme-pay"
        icon={<IconGlobe size={16} />}
        help={`${originHost}/w/${slugPreview} · lowercase letters, numbers and dashes · can’t be changed later`}
        name={slugField.name}
        inputRef={slugField.ref}
        onChange={(event) => {
          slugEditedRef.current = true;
          setSlugValue(event.target.value);
          void slugField.onChange(event);
        }}
        onBlur={(event) => {
          void slugField.onBlur(event);
        }}
        error={errors.slug?.message}
      />

      <Select
        id="workspace-timezone"
        label="Time zone"
        options={timeZoneOptions}
        name={timeZoneField.name}
        selectRef={timeZoneField.ref}
        onChange={(event) => {
          void timeZoneField.onChange(event);
        }}
        onBlur={(event) => {
          void timeZoneField.onBlur(event);
        }}
        error={errors.timeZone?.message}
      />

      <p className="text-small text-text-tertiary">
        Daily budgets reset and reports are grouped at midnight in this time zone.
      </p>

      <div className="flex w-full items-center gap-12 py-4">
        {onCancel !== undefined ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <div className="flex-1" />
        <Button
          type="submit"
          variant="primary"
          icon={<IconPlus size={16} />}
          disabled={isSubmitting || mutation.isPending}
          loading={isSubmitting || mutation.isPending}
        >
          Create workspace
        </Button>
      </div>
    </form>
  );
}
