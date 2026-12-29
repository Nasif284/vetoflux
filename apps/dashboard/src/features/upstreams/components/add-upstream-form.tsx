import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { IconChevronRight } from "../../../shared/ui/icons/chevron-right.tsx";
import { type FormLayout, FormLayouts } from "../constants/form-layouts.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { useAddUpstream } from "../hooks/use-add-upstream.ts";
import type {
  IAddUpstreamInput,
  UpstreamKind,
  IUpstreamSummary,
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
import { UpstreamKindCards } from "./upstream-kind-cards.tsx";
import { UpstreamKindPicker } from "./upstream-kind-picker.tsx";

export interface IAddUpstreamFormProps {
  readonly workspaceId: string;
  readonly kind: UpstreamKind;
  readonly onKindChange: (kind: UpstreamKind) => void;
  /** Only for the cards layout: the flat one has no Cancel. */
  readonly onCancel?: () => void;
  /** Runs only while the form is still on screen. */
  readonly onAdded: (upstream: IUpstreamSummary) => void;
  /** Runs for every added upstream, also when the person left the form meanwhile. */
  readonly onSaved?: (upstream: IUpstreamSummary) => void;
  readonly layout?: FormLayout;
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
  onSaved,
  layout = FormLayouts.CARDS,
}: IAddUpstreamFormProps) {
  const formId = useId();
  const { run: addUpstream, isPending } = useAddUpstream(workspaceId, onSaved);
  const [banner, setBanner] = useState<IDisplayError | null>(null);
  const form = useForm<AddUpstreamFormValues, unknown, IAddUpstreamInput>({
    resolver: zodResolver(addUpstreamSchema),
    defaultValues: emptyAddUpstreamForm(kind),
  });
  const provider = useWatch({ control: form.control, name: "provider" });

  function changeKind(nextKind: UpstreamKind): void {
    setBanner(null);
    form.reset(emptyAddUpstreamForm(nextKind, form.getValues("name")));
    onKindChange(nextKind);
  }

  function submit(input: IAddUpstreamInput): void {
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

  const isFlat = layout === FormLayouts.FLAT;
  const KindPicker = isFlat ? UpstreamKindCards : UpstreamKindPicker;
  const fields = (
    <>
      <UpstreamConnectionFields
        key={`connection-${kind}`}
        idPrefix={formId}
        kind={kind}
        form={form}
        layout={layout}
      />
      {kind === UpstreamKinds.MCP_LOCAL ? (
        <RunWrapperCard layout={layout} />
      ) : (
        <UpstreamCredentialCard
          key={`credential-${kind}-${provider}`}
          idPrefix={formId}
          kind={kind}
          form={form}
          layout={layout}
        />
      )}
    </>
  );

  return (
    <div className="flex w-full items-start gap-24">
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(submit)(event);
        }}
        className={`flex min-w-0 flex-1 flex-col ${isFlat ? "gap-24" : "gap-20"}`}
      >
        <KindPicker idPrefix={formId} kind={kind} onChange={changeKind} />
        {isFlat && kind !== UpstreamKinds.MCP_LOCAL ? (
          <div className="flex w-full flex-col gap-12">{fields}</div>
        ) : (
          fields
        )}
        {kind === UpstreamKinds.MCP_REMOTE ? (
          <TestConnectionSection workspaceId={workspaceId} form={form} layout={layout} />
        ) : null}
        <ErrorBanner error={banner} />
        {isFlat ? (
          <div className="flex w-full justify-end border-t border-border-default py-16">
            <Button type="submit" loading={isPending} icon={<IconChevronRight size={16} />}>
              Add upstream
            </Button>
          </div>
        ) : (
          <div className="flex w-full items-center justify-end gap-8">
            <Button variant="secondary" disabled={isPending} onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" loading={isPending}>
              Add upstream
            </Button>
          </div>
        )}
      </form>
      {isFlat ? null : (
        <div className="w-[340px] shrink-0">
          <NextStepsCard kind={kind} />
        </div>
      )}
    </div>
  );
}
