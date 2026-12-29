import { useId } from "react";
import { Card } from "../../../shared/ui/card.tsx";
import { TextField } from "../../../shared/ui/text-field.tsx";
import { PROVIDER_LABELS } from "../constants/providers.ts";
import { TRANSPORT_LABELS } from "../constants/transports.ts";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";

export interface IUpstreamReadOnlySettingsProps {
  readonly upstream: IUpstreamSummary;
  readonly canManage: boolean;
}

export function providerText({ provider }: IUpstreamSummary): string {
  return provider === null ? "" : PROVIDER_LABELS[provider];
}

/** For people who may not change it, and for a local server, which has nothing to change. */
export function UpstreamReadOnlySettings({ upstream, canManage }: IUpstreamReadOnlySettingsProps) {
  const id = useId();
  const isLocal = upstream.kind === UpstreamKinds.MCP_LOCAL;

  return (
    <Card title="Connection" description="Changes reach the gateway within a few seconds.">
      <div className="flex w-full items-start gap-16">
        <TextField
          id={`${id}-name`}
          label="Name"
          value={upstream.name}
          help={canManage ? "The name can’t be changed." : undefined}
          disabled
        />
        {upstream.transport !== null ? (
          <TextField
            id={`${id}-transport`}
            label="Transport"
            value={TRANSPORT_LABELS[upstream.transport]}
            disabled
          />
        ) : (
          <TextField
            id={`${id}-provider`}
            label="Provider"
            value={providerText(upstream)}
            disabled
          />
        )}
      </div>
      {isLocal ? (
        <p className="text-small text-text-tertiary">
          There is nothing else to set: a local server has no URL and no credential.
        </p>
      ) : (
        <TextField
          id={`${id}-url`}
          label={upstream.kind === UpstreamKinds.LLM_PROVIDER ? "Base URL" : "Server URL"}
          value={upstream.baseUrl ?? ""}
          disabled
        />
      )}
    </Card>
  );
}
