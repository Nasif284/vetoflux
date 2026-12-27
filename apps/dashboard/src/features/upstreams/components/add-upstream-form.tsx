import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { useAddUpstream } from "../hooks/use-add-upstream.ts";
import type {
  AddUpstreamInput,
  UpstreamKind,
  UpstreamSummary,
} from "../interfaces/upstreams.interfaces.ts";
import { mapAddUpstreamError } from "../messages/upstreams.messages.ts";
import {
  type AddUpstreamField,
  type AddUpstreamFormValues,
  addUpstreamSchema,
  emptyAddUpstreamForm,
} from "../validators/add-upstream.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";
import { NextStepsCard } from "./next-steps-card.tsx";
import { RunWrapperCard } from "./run-wrapper-card.tsx";
import { TestConnectionSection } from "./test-connection-section.tsx";
import { UpstreamConnectionFields } from "./upstream-connection-fields.tsx";
import { UpstreamCredentialCard } from "./upstream-credential-card.tsx";
import { UpstreamKindPicker } from "./upstream-kind-picker.tsx";

export interface AddUpstreamFormProps {
  readonly workspaceId: string;
  readonly kind: UpstreamKind;
  readonly onKindChange: (kind: UpstreamKind) => void;
  readonly onCancel: () => void;
  readonly onAdded: (upstream: UpstreamSummary) => void;
}

const FIELD_ORDER: readonly AddUpstreamField[] = [
  "provider",
  "name",
  "transport",
  "baseUrl",
  "authType",
  "authHeaderName",
  "secret",
  "username",
  "password",
];

export function AddUpstreamForm({
  workspaceId,
  kind,
  onKindChange,
  onCancel,
  onAdded,
}: AddUpstreamFormProps) {
  const formId = useId();
  const { run: addUpstream, isPending } = useAddUpstream(workspaceId);
  const [banner, setBanner] = useState<DisplayError | null>(null);
  const form = useForm<AddUpstreamFormValues, unknown, AddUpstreamInput>({
    resolver: zodResolver(addUpstreamSchema),
    defaultValues: emptyAddUpstreamForm(kind),
  });
  const provider = useWatch({ control: form.control, name: "provider" });

  function changeKind(nextKind: UpstreamKind): void {
    setBanner(null);
    form.reset(emptyAddUpstreamForm(nextKind, form.getValues("name")));
    onKindChange(nextKind);
  }

  function submit(input: AddUpstreamInput): void {
    setBanner(null);
    addUpstream(input, {
      onDone: (upstream) => {
        form.reset(emptyAddUpstreamForm(kind));
        onAdded(upstream);
      },
      onFailed: (error) => {
        const mapped = mapAddUpstreamError(error, input.authType);
        setBanner(mapped.banner ?? null);
        applyFieldErrors(mapped.fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
          form.setError(field, { message }, { shouldFocus });
        });
      },
    });
  }

  return (
    <div className="flex w-full items-start gap-24">
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(submit)(event);
        }}
        className="flex min-w-0 flex-1 flex-col gap-20"
      >
        <UpstreamKindPicker idPrefix={formId} kind={kind} onChange={changeKind} />
        <UpstreamConnectionFields
          key={`connection-${kind}`}
          idPrefix={formId}
          kind={kind}
          form={form}
        />
        {kind === UpstreamKinds.MCP_LOCAL ? (
          <RunWrapperCard />
        ) : (
          <UpstreamCredentialCard
            key={`credential-${kind}-${provider}`}
            idPrefix={formId}
            kind={kind}
            form={form}
          />
        )}
        {kind === UpstreamKinds.MCP_REMOTE ? (
          <TestConnectionSection workspaceId={workspaceId} form={form} />
        ) : null}
        <ErrorBanner error={banner} />
        <div className="flex w-full items-center justify-end gap-8">
          <Button variant="secondary" disabled={isPending} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" loading={isPending}>
            Add upstream
          </Button>
        </div>
      </form>
      <div className="w-[340px] shrink-0">
        <NextStepsCard kind={kind} />
      </div>
    </div>
  );
}
