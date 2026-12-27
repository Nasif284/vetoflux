import { useState } from "react";
import { useNavigate } from "react-router";
import { canManageUpstreams, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { AddUpstreamForm } from "../components/add-upstream-form.tsx";
import { BackLink } from "../components/back-link.tsx";
import { UpstreamKinds } from "../constants/upstream-kinds.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export interface AddUpstreamPageProps {
  readonly buildUpstreamsPath: (slug: string) => string;
  readonly buildUpstreamPath: (slug: string, upstreamId: string) => string;
}

export function AddUpstreamPage({ buildUpstreamsPath, buildUpstreamPath }: AddUpstreamPageProps) {
  const workspace = useCurrentWorkspace();
  const navigate = useNavigate();
  const [kind, setKind] = useState<UpstreamKind>(UpstreamKinds.MCP_REMOTE);
  const upstreamsPath = buildUpstreamsPath(workspace.slug);

  return (
    <WorkspacePage breadcrumb={{ section: "Upstreams", current: "Add upstream" }}>
      <BackLink to={upstreamsPath} label="Upstreams" />
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Add upstream</h1>
        <p className="text-body text-text-secondary">
          {kind === UpstreamKinds.MCP_REMOTE
            ? "Connect a server or provider, test it, then Vetoflux syncs its tools."
            : "Connect a server or provider that your agents reach through Vetoflux."}
        </p>
      </div>
      {canManageUpstreams(workspace.myRole) ? (
        <AddUpstreamForm
          workspaceId={workspace.workspaceId}
          kind={kind}
          onKindChange={setKind}
          onCancel={() => {
            void navigate(upstreamsPath);
          }}
          onAdded={(upstreamId) => {
            // Replaced, so Back does not open the empty form again.
            void navigate(buildUpstreamPath(workspace.slug, upstreamId), { replace: true });
          }}
        />
      ) : (
        <p className="text-body text-text-secondary">Only owners and admins can add an upstream.</p>
      )}
    </WorkspacePage>
  );
}
