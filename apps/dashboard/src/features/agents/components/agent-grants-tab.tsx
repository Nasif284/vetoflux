import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { useAllUpstreams, type IUpstreamSummary } from "../../upstreams/index.ts";
import { useLoadCurrentGrants } from "../hooks/use-load-current-grants.ts";
import type { IAgentDetail, IAgentGrant } from "../interfaces/agents.interfaces.ts";
import { grantFor } from "../lib/grant-check.ts";
import { mapLoadError } from "../messages/agents.messages.ts";
import { GRANT_ALREADY_REMOVED_COPY } from "../messages/grants.messages.ts";
import { AgentGrantRow } from "./agent-grant-row.tsx";
import { AgentGrantsTable } from "./agent-grants-table.tsx";
import { ErrorBanner } from "./error-banner.tsx";
import { Note } from "./note.tsx";
import { RemoveGrantDialog } from "./remove-grant-dialog.tsx";
import { type IEditedGrant, SetGrantDrawer } from "./set-grant-drawer.tsx";

export interface IAgentGrantsTabProps {
  readonly workspaceId: string;
  readonly agent: IAgentDetail;
  readonly canEdit: boolean;
  readonly buildUpstreamPath: (upstreamId: string) => string;
  readonly onNotice: (notice: IDisplayError | null) => void;
}

type OpenPanel =
  | { readonly kind: "none" }
  /** `edited` is null for a new grant. */
  | { readonly kind: "set"; readonly edited: IEditedGrant | null }
  | { readonly kind: "remove"; readonly grant: IAgentGrant };

const CLOSED: OpenPanel = { kind: "none" };

export function AgentGrantsTab({
  workspaceId,
  agent,
  canEdit,
  buildUpstreamPath,
  onNotice,
}: IAgentGrantsTabProps) {
  const upstreamsQuery = useAllUpstreams(workspaceId);
  const loadGrants = useLoadCurrentGrants(workspaceId, agent.id);
  const [panel, setPanel] = useState<OpenPanel>(CLOSED);
  const upstreams = upstreamsQuery.data;

  function openRemove(grant: IAgentGrant): void {
    onNotice(null);
    // Drops a form that is still loading, so it can't open over this dialog.
    loadGrants.reset();
    setPanel({ kind: "remove", grant });
  }

  /** `upstream` is null for a new grant. */
  function openForm(upstream: IUpstreamSummary | null): void {
    onNotice(null);
    loadGrants.mutate(undefined, {
      onSuccess: (current) => {
        const grant = upstream === null ? null : grantFor(current, upstream.id);
        if (upstream !== null && grant === null) {
          onNotice(GRANT_ALREADY_REMOVED_COPY);
          return;
        }
        const edited = upstream !== null && grant !== null ? { grant, upstream } : null;
        setPanel({ kind: "set", edited });
      },
      onError: (error) => {
        onNotice(mapLoadError(error, "Could not load the current grants"));
      },
    });
  }

  function close(): void {
    setPanel(CLOSED);
  }

  const addButton = canEdit ? (
    <Button
      icon={<IconPlus size={16} />}
      disabled={upstreams === undefined}
      onClick={() => {
        openForm(null);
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
        {loadGrants.isPending ? <Spinner size="sm" label="Loading the current grants" /> : null}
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
                      openForm(upstream);
                    }
                  }}
                  onRemove={() => {
                    openRemove(grant);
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
          onRemove={openRemove}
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
