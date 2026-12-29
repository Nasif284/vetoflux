import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors } from "../../../shared/errors/field-errors.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import { Drawer } from "../../../shared/ui/drawer.tsx";
import { useUpstreamTools } from "../../tools/index.ts";
import { UpstreamKinds, type IUpstreamSummary } from "../../upstreams/index.ts";
import { MAX_GRANT_TOOLS, ToolScopes } from "../constants/grant-limits.ts";
import { useSetAgentGrant } from "../hooks/use-set-agent-grant.ts";
import type {
  IAgentDetail,
  IAgentGrant,
  ISetAgentGrantInput,
} from "../interfaces/agents.interfaces.ts";
import { GrantChangedError, GrantUnknownError } from "../lib/grant-check.ts";
import { grantSubtitle, toGrantFormValues } from "../lib/grant-form.ts";
import { missingToolNames } from "../lib/missing-tool-names.ts";
import { mapSetGrantError } from "../messages/grants.messages.ts";
import {
  type SetGrantField,
  type SetGrantFormValues,
  setGrantSchema,
} from "../validators/set-grant.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";
import { GrantAccessFields } from "./grant-access-fields.tsx";
import { GrantUpstreamField } from "./grant-upstream-field.tsx";

export interface IEditedGrant {
  readonly grant: IAgentGrant;
  readonly upstream: IUpstreamSummary;
}

export interface ISetGrantDrawerProps {
  readonly workspaceId: string;
  readonly agent: IAgentDetail;
  /** Null for a new grant. */
  readonly edited: IEditedGrant | null;
  /** For a new grant: the upstream that is chosen when the drawer opens. */
  readonly startUpstream?: IUpstreamSummary;
  readonly upstreams: readonly IUpstreamSummary[];
  readonly canEdit: boolean;
  readonly buildUpstreamPath: (upstreamId: string) => string;
  readonly onClose: () => void;
  readonly onRemove: (grant: IAgentGrant) => void;
}

const FIELD_ORDER: readonly SetGrantField[] = ["tickedNames", "typedNames", "maxOutputTokens"];

export function SetGrantDrawer({
  workspaceId,
  agent,
  edited,
  startUpstream,
  upstreams,
  canEdit,
  buildUpstreamPath,
  onClose,
  onRemove,
}: ISetGrantDrawerProps) {
  const formId = useId();
  const [upstream, setUpstream] = useState(edited?.upstream ?? startUpstream ?? null);
  const [shownGrant, setShownGrant] = useState(edited?.grant ?? null);
  // The answer to an earlier save of this form was lost, so that one may be saved.
  const [mayBeSaved, setMayBeSaved] = useState(false);
  const setGrant = useSetAgentGrant(workspaceId, agent.id);
  const form = useForm<SetGrantFormValues, unknown, ISetAgentGrantInput>({
    resolver: zodResolver(setGrantSchema),
    defaultValues: toGrantFormValues(upstream, edited?.grant),
  });
  const [toolScope, tickedNames] = useWatch({
    control: form.control,
    name: ["toolScope", "tickedNames"],
  });

  const isRemote = upstream?.kind === UpstreamKinds.MCP_REMOTE;
  const toolsQuery = useUpstreamTools(workspaceId, isRemote ? upstream.id : null);
  // Security: a failed reload keeps the old list, which must not count as every tool.
  const tools = toolsQuery.isSuccess ? toolsQuery.data : undefined;
  const choices = upstreams.filter(
    ({ id }) => id === upstream?.id || !agent.grants.some((grant) => grant.upstreamId === id),
  );
  const isChecklistReady =
    tools !== undefined &&
    tools.length > 0 &&
    tickedNames.length <= MAX_GRANT_TOOLS &&
    missingToolNames(tools, tickedNames).length === 0;
  const { isDirty } = form.formState;
  // Security: a second click must not save what the person has not looked at yet.
  const needsNewChoice = setGrant.error instanceof GrantChangedError && !isDirty;
  const canSave =
    canEdit &&
    !needsNewChoice &&
    upstream !== null &&
    (!isRemote || toolScope === ToolScopes.ALL || isChecklistReady);
  // Worked out here and not when the save failed: only the reloaded agent tells the 409s apart.
  const banner =
    upstream !== null && setGrant.isError
      ? mapSetGrantError(setGrant.error, upstream.kind, agent.archivedAt !== null, mayBeSaved)
          .banner
      : null;

  function changeUpstream(next: IUpstreamSummary | null): void {
    setGrant.reset();
    setMayBeSaved(false);
    setUpstream(next);
    setShownGrant(null);
    form.reset(toGrantFormValues(next));
  }

  function submit(input: ISetAgentGrantInput): void {
    if (!canSave) {
      return;
    }
    if (setGrant.error instanceof GrantChangedError) {
      setMayBeSaved(false);
    }
    setGrant.mutate(
      { upstreamId: upstream.id, input, shown: shownGrant },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (error instanceof GrantChangedError) {
            setShownGrant(error.current);
            form.reset(toGrantFormValues(upstream, error.current ?? undefined));
            return;
          }
          if (!(error instanceof GrantUnknownError) && isLostAnswer(error)) {
            setMayBeSaved(true);
          }
          const { fieldErrors } = mapSetGrantError(error, upstream.kind, false, mayBeSaved);
          applyFieldErrors(fieldErrors, FIELD_ORDER, (field, message, shouldFocus) => {
            form.setError(field, { message }, { shouldFocus });
          });
        },
      },
    );
  }

  return (
    <Drawer
      onClose={onClose}
      isBusy={setGrant.isPending}
      title={upstream === null ? "Add a grant" : `Grant for ${upstream.name}`}
      description={grantSubtitle(agent.name, upstream, tools)}
      footer={
        <>
          {shownGrant !== null && canEdit ? (
            <Button
              variant="ghost"
              disabled={setGrant.isPending}
              onClick={() => {
                onRemove(shownGrant);
              }}
            >
              Remove grant
            </Button>
          ) : null}
          <div className="flex-1" />
          <Button variant="secondary" disabled={setGrant.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={!canSave} loading={setGrant.isPending}>
            Save grant
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(submit)(event);
        }}
        className="flex flex-col gap-12"
      >
        <ErrorBanner error={banner} />
        <GrantUpstreamField
          id={`${formId}-upstream`}
          upstream={upstream}
          choices={shownGrant === null ? choices : null}
          disabled={setGrant.isPending}
          onChange={changeUpstream}
        />
        {choices.length === 0 ? (
          <Banner
            tone="neutral"
            title="No upstream left to add"
            message="This agent has a grant for every upstream. Edit one, or add an upstream first."
          />
        ) : null}
        {upstream !== null ? (
          <fieldset disabled={setGrant.isPending} className="contents">
            <GrantAccessFields
              idPrefix={formId}
              form={form}
              upstream={upstream}
              upstreamPath={buildUpstreamPath(upstream.id)}
              savedGrant={shownGrant ?? undefined}
              tools={tools}
              haveToolsFailed={toolsQuery.isError}
              onReloadTools={() => {
                void toolsQuery.refetch();
              }}
            />
          </fieldset>
        ) : null}
      </form>
    </Drawer>
  );
}
