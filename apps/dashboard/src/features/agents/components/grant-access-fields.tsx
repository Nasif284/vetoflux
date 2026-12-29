import { type UseFormReturn, useWatch } from "react-hook-form";
import { textFieldProps } from "../../../shared/lib/field-props.ts";
import { TextField } from "../../../shared/ui/text-field.tsx";
import type { IToolSummary } from "../../tools/index.ts";
import { UpstreamKinds, type IUpstreamSummary } from "../../upstreams/index.ts";
import { ToolScopes } from "../constants/grant-limits.ts";
import type { IAgentGrant, ISetAgentGrantInput } from "../interfaces/agents.interfaces.ts";
import type { SetGrantFormValues } from "../validators/set-grant.schema.ts";
import { GrantScopeChoice } from "./grant-scope-choice.tsx";
import { GrantToolChecklist } from "./grant-tool-checklist.tsx";
import { GrantToolNamesField } from "./grant-tool-names-field.tsx";

export type GrantForm = UseFormReturn<SetGrantFormValues, unknown, ISetAgentGrantInput>;

export interface IGrantAccessFieldsProps {
  readonly idPrefix: string;
  readonly form: GrantForm;
  readonly upstream: IUpstreamSummary;
  readonly upstreamPath: string;
  readonly savedGrant: IAgentGrant | undefined;
  /** Every tool of a remote MCP server; undefined while they load. */
  readonly tools: readonly IToolSummary[] | undefined;
  readonly haveToolsFailed: boolean;
  readonly onReloadTools: () => void;
}

export function GrantAccessFields({
  idPrefix,
  form,
  upstream,
  upstreamPath,
  savedGrant,
  tools,
  haveToolsFailed,
  onReloadTools,
}: IGrantAccessFieldsProps) {
  const { control, register, setValue, formState } = form;
  const { errors, isSubmitted } = formState;
  const [toolScope, tickedNames, typedNames] = useWatch({
    control,
    name: ["toolScope", "tickedNames", "typedNames"],
  });

  if (upstream.kind === UpstreamKinds.LLM_PROVIDER) {
    return (
      <>
        <p className="text-small text-text-tertiary">
          The agent can use every model of this provider.
        </p>
        <TextField
          {...textFieldProps(register("maxOutputTokens"))}
          id={`${idPrefix}-tokens`}
          label="Max output tokens"
          help="1 to 200,000. Empty = no cap"
          error={errors.maxOutputTokens?.message}
        />
      </>
    );
  }

  const isRemote = upstream.kind === UpstreamKinds.MCP_REMOTE;
  const isListed = toolScope === ToolScopes.LISTED;
  return (
    <>
      <GrantScopeChoice
        scope={toolScope}
        listedLabel={isRemote ? "Only the tools ticked below" : "Only the tools listed below"}
        onChange={(scope) => {
          setValue("toolScope", scope, { shouldDirty: true });
        }}
      />
      {isListed && isRemote ? (
        <GrantToolChecklist
          key={`${upstream.id}:${savedGrant?.updatedAt ?? ""}`}
          tools={tools}
          hasFailed={haveToolsFailed}
          onRetry={onReloadTools}
          grantedNames={savedGrant?.allowedToolNames ?? []}
          tickedNames={tickedNames}
          onChange={(names) => {
            setValue("tickedNames", names, { shouldValidate: isSubmitted, shouldDirty: true });
          }}
          error={errors.tickedNames?.message}
          upstreamPath={upstreamPath}
        />
      ) : null}
      {isListed && !isRemote ? (
        <GrantToolNamesField
          id={`${idPrefix}-names`}
          text={typedNames}
          error={errors.typedNames?.message}
          field={register("typedNames")}
        />
      ) : null}
    </>
  );
}
