import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import {
  type AgentDetail,
  type AgentGrant,
  type EditedGrant,
  ErrorBanner,
  GRANT_ALREADY_REMOVED_COPY,
  RemoveGrantDialog,
  SetGrantDrawer,
} from "../../agents/index.ts";
import type { UpstreamSummary } from "../../upstreams/index.ts";
import { type SetupStep, SetupSteps } from "../constants/setup-steps.ts";
import { AgentAccessTable } from "./agent-access-table.tsx";
import { EarlierStepNotice } from "./earlier-step-notice.tsx";

export interface AgentAccessSectionProps {
  readonly workspaceId: string;
  readonly agent: AgentDetail;
  readonly upstreams: readonly UpstreamSummary[];
  readonly buildUpstreamPath: (upstreamId: string) => string;
  readonly onOpenStep: (step: SetupStep) => void;
}

type OpenPanel =
  | { readonly kind: "none" }
  /** `edited` is null for a new grant. */
  | {
      readonly kind: "set";
      readonly upstream: UpstreamSummary;
      readonly edited: EditedGrant | null;
    }
  | { readonly kind: "remove"; readonly grant: AgentGrant };

const CLOSED: OpenPanel = { kind: "none" };

export function AgentAccessSection({
  workspaceId,
  agent,
  upstreams,
  buildUpstreamPath,
  onOpenStep,
}: AgentAccessSectionProps) {
  const [panel, setPanel] = useState<OpenPanel>(CLOSED);
  const [notice, setNotice] = useState<DisplayError | null>(null);

  function close(): void {
    setPanel(CLOSED);
  }

  return (
    <div className="flex w-full flex-col gap-12">
      <h3 className="text-heading-3 text-text-primary">Can reach</h3>
      <ErrorBanner error={notice} />
      {upstreams.length === 0 ? (
        <EarlierStepNotice
          title="Connect an upstream first"
          step={SetupSteps.CONNECT_UPSTREAM}
          onOpenStep={onOpenStep}
        />
      ) : (
        <AgentAccessTable
          grants={agent.grants}
          upstreams={upstreams}
          onOpen={(upstream, grant) => {
            setNotice(null);
            const edited = grant === undefined ? null : { grant, upstream };
            setPanel({ kind: "set", upstream, edited });
          }}
        />
      )}
      {panel.kind === "set" ? (
        <SetGrantDrawer
          workspaceId={workspaceId}
          agent={agent}
          edited={panel.edited}
          startUpstream={panel.upstream}
          upstreams={upstreams}
          canEdit
          buildUpstreamPath={buildUpstreamPath}
          onClose={close}
          onRemove={(grant) => {
            setPanel({ kind: "remove", grant });
          }}
        />
      ) : null}
      {panel.kind === "remove" ? (
        <RemoveGrantDialog
          workspaceId={workspaceId}
          agent={agent}
          grant={panel.grant}
          onClose={close}
          onAlreadyRemoved={() => {
            close();
            setNotice(GRANT_ALREADY_REMOVED_COPY);
          }}
        />
      ) : null}
    </div>
  );
}
