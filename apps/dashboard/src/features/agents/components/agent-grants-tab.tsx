import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { useAllUpstreams } from "../../upstreams/index.ts";
import type { AgentDetail, AgentGrant } from "../interfaces/agents.interfaces.ts";
import { mapLoadError } from "../messages/agents.messages.ts";
import { GRANT_ALREADY_REMOVED_COPY } from "../messages/grants.messages.ts";
import { AgentGrantRow } from "./agent-grant-row.tsx";
import { AgentGrantsTable } from "./agent-grants-table.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { Note } from "./note.tsx";
import { RemoveGrantDialog } from "./remove-grant-dialog.tsx";
import { type EditedGrant, SetGrantDrawer } from "./set-grant-drawer.tsx";

export interface AgentGrantsTabProps {
  readonly workspaceId: string;
  readonly agent: AgentDetail;
  readonly canEdit: boolean;
  readonly buildUpstreamPath: (upstreamId: string) => string;
  readonly onNotice: (notice: DisplayError | null) => void;
}

type OpenPanel =
  | { readonly kind: "none" }
  /** `edited` is null for a new grant. */
  | { readonly kind: "set"; readonly edited: EditedGrant | null }
  | { readonly kind: "remove"; readonly grant: AgentGrant };

const CLOSED: OpenPanel = { kind: "none" };

export function AgentGrantsTab({
  workspaceId,
  agent,
  canEdit,
  buildUpstreamPath,
  onNotice,
}: AgentGrantsTabProps) {
  const upstreamsQuery = useAllUpstreams(workspaceId);
  const [panel, setPanel] = useState<OpenPanel>(CLOSED);
  const upstreams = upstreamsQuery.data;

  function open(next: OpenPanel): void {
    onNotice(null);
    setPanel(next);
  }

  function close(): void {
    setPanel(CLOSED);
  }

  const addButton = canEdit ? (
    <Button
      icon={<IconPlus size={16} />}
      disabled={upstreams === undefined}
      onClick={() => {
        open({ kind: "set", edited: null });
      }}
    >
      Add grant
    </Button>
  ) : undefined;

  return (
    <div className="flex w-full flex-col gap-24">
      <div className="flex w-full items-center gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h2 className="text-heading-3 text-text-primary">What this agent can reach</h2>
          <p className="text-small text-text-secondary">
            One grant per upstream. Without a grant the agent cannot reach that upstream at all. A
            grant only opens access: rules can still block a call or hold it for approval.
          </p>
        </div>
        {agent.grants.length > 0 ? addButton : null}
      </div>
      {upstreamsQuery.isError ? (
        <ErrorBanner
          error={mapLoadError(upstreamsQuery.error, "Could not load upstreams")}
          onRetry={() => {
            void upstreamsQuery.refetch();
          }}
        />
      ) : null}
      {agent.grants.length === 0 ? (
        <EmptyState
          icon={<IconAgents size={20} />}
          title="No grants yet"
          message="Without a grant this agent can't reach any upstream."
          action={addButton}
        />
      ) : (
        <>
          <AgentGrantsTable>
            {agent.grants.map((grant) => {
              const upstream = upstreams?.find(({ id }) => id === grant.upstreamId);
              return (
                <AgentGrantRow
                  key={grant.upstreamId}
                  grant={grant}
                  kind={upstream?.kind}
                  canEdit={canEdit}
                  onEdit={() => {
                    if (upstream !== undefined) {
                      open({ kind: "set", edited: { grant, upstream } });
                    }
                  }}
                  onRemove={() => {
                    open({ kind: "remove", grant });
                  }}
                />
              );
            })}
          </AgentGrantsTable>
          <Note text="Tools not in the list fail for this agent even when no rule mentions them. Held tools stay uncallable for every agent until an admin reviews them on Tools." />
        </>
      )}
      {panel.kind === "set" && upstreams !== undefined ? (
        <SetGrantDrawer
          workspaceId={workspaceId}
          agent={agent}
          edited={panel.edited}
          upstreams={upstreams}
          canEdit={canEdit}
          buildUpstreamPath={buildUpstreamPath}
          onClose={close}
          onRemove={(grant) => {
            open({ kind: "remove", grant });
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
            onNotice(GRANT_ALREADY_REMOVED_COPY);
          }}
        />
      ) : null}
    </div>
  );
}
