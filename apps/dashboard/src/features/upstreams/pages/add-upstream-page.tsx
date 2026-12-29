import { useState } from "react";
import { useNavigate } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { isLostAnswer } from "../../../shared/errors/lost-answer.ts";
import { Spinner } from "../../../shared/ui/spinner.tsx";
import { canManageUpstreams, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { AddUpstreamForm } from "../components/add-upstream-form.tsx";
import { BackLink } from "../components/back-link.tsx";
import { UpstreamAddedPanel } from "../components/upstream-added-panel.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import { UpstreamTabs } from "../constants/upstream-tabs.ts";
import { useSyncTools } from "../hooks/use-sync-tools.ts";
import type { UpstreamKind, IUpstreamSummary } from "../interfaces/upstreams.interfaces.ts";
import { mapSyncError } from "../messages/sync.messages.ts";

export interface IAddUpstreamPageProps {
  readonly buildUpstreamsPath: (slug: string) => string;
  readonly buildUpstreamPath: (slug: string, upstreamId: string) => string;
}

function subtitle(kind: UpstreamKind, syncError: IDisplayError | null, maySync: boolean): string {
  if (maySync) {
    return "The upstream is saved. Open its page to see its tools.";
  }
  if (syncError !== null) {
    return "The upstream is saved. Fix the problem on its page, then sync again.";
  }
  return kind === UpstreamKinds.MCP_REMOTE
    ? "Connect a server or provider, test it, then Vetoflux syncs its tools."
    : "Connect a server or provider that your agents reach through Vetoflux.";
}

export function AddUpstreamPage({ buildUpstreamsPath, buildUpstreamPath }: IAddUpstreamPageProps) {
  const workspace = useCurrentWorkspace();
  const navigate = useNavigate();
  const [kind, setKind] = useState<UpstreamKind>(UpstreamKinds.MCP_REMOTE);
  // Once this is set the form is gone, so nobody can add the same upstream twice.
  const [added, setAdded] = useState<IUpstreamSummary | null>(null);
  const [syncError, setSyncError] = useState<IDisplayError | null>(null);
  const [maySync, setMaySync] = useState(false);
  const syncTools = useSyncTools(workspace.workspaceId);
  const upstreamsPath = buildUpstreamsPath(workspace.slug);

  function openUpstream({ id }: IUpstreamSummary, search = ""): void {
    // Replaced, so Back does not open the empty form again.
    void navigate(`${buildUpstreamPath(workspace.slug, id)}${search}`, { replace: true });
  }

  function handleAdded(upstream: IUpstreamSummary): void {
    if (upstream.kind !== UpstreamKinds.MCP_REMOTE) {
      openUpstream(upstream);
      return;
    }
    setAdded(upstream);
    syncTools.mutate(upstream, {
      onSuccess: () => {
        openUpstream(upstream, `?tab=${UpstreamTabs.TOOLS}`);
      },
      onError: (error) => {
        setSyncError(mapSyncError(error));
        setMaySync(isLostAnswer(error));
      },
    });
  }

  function renderContent() {
    if (!canManageUpstreams(workspace.myRole)) {
      return (
        <p className="text-body text-text-secondary">Only owners and admins can add an upstream.</p>
      );
    }
    if (added === null) {
      return (
        <AddUpstreamForm
          workspaceId={workspace.workspaceId}
          kind={kind}
          onKindChange={setKind}
          onCancel={() => {
            void navigate(upstreamsPath);
          }}
          onAdded={handleAdded}
        />
      );
    }
    if (syncError === null) {
      return (
        <div className="flex items-center gap-8">
          <Spinner size="sm" label="Syncing" />
          <p className="text-body text-text-secondary">
            {`${added.name} is added. Reading its tools…`}
          </p>
        </div>
      );
    }
    return (
      <UpstreamAddedPanel
        name={added.name}
        syncError={syncError}
        maySync={maySync}
        onOpen={() => {
          openUpstream(added);
        }}
      />
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Upstreams", current: "Add upstream" }}>
      <BackLink to={upstreamsPath} label="Upstreams" />
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Add upstream</h1>
        <p className="text-body text-text-secondary">{subtitle(kind, syncError, maySync)}</p>
      </div>
      {renderContent()}
    </WorkspacePage>
  );
}
