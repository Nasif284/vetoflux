import { useParams } from "react-router";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { canManageUpstreams, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { BackLink } from "../components/back-link.tsx";
import { ErrorBanner } from "../components/error-banner.tsx";
import { UpstreamDetailView } from "../components/upstream-detail-view.tsx";
import { UpstreamNotFound } from "../components/upstream-not-found.tsx";
import { useUpstream } from "../hooks/use-upstream.ts";
import type { RenderToolsTab } from "../interfaces/tools-tab.interfaces.ts";
import {
  isNotFound,
  mapLoadError,
  UPSTREAM_ARCHIVED_COPY,
} from "../messages/upstreams.messages.ts";
import { parseUpstreamId } from "../validators/upstream-id.schema.ts";

export interface IUpstreamDetailPageProps {
  readonly buildUpstreamsPath: (slug: string) => string;
  readonly buildAgentPath: (slug: string, agentId: string) => string;
  readonly renderToolsTab: RenderToolsTab;
}

export function UpstreamDetailPage({
  buildUpstreamsPath,
  buildAgentPath,
  renderToolsTab,
}: IUpstreamDetailPageProps) {
  const workspace = useCurrentWorkspace();
  const params = useParams<{ upstreamId: string }>();
  const upstreamId = parseUpstreamId(params.upstreamId);
  const upstreamQuery = useUpstream(workspace.workspaceId, upstreamId);
  const upstreamsPath = buildUpstreamsPath(workspace.slug);

  if (upstreamId === null || isNotFound(upstreamQuery.error)) {
    // An upstream that was here a moment ago can only be gone because someone archived it.
    const notice = upstreamQuery.data !== undefined ? UPSTREAM_ARCHIVED_COPY : null;
    return <UpstreamNotFound upstreamsPath={upstreamsPath} notice={notice} />;
  }

  const loadError = upstreamQuery.isError
    ? mapLoadError(upstreamQuery.error, "Could not load upstream")
    : null;

  return (
    <WorkspacePage
      breadcrumb={{ section: "Upstreams", current: upstreamQuery.data?.name ?? "Upstream" }}
    >
      <BackLink to={upstreamsPath} label="Upstreams" />
      <ErrorBanner
        error={loadError}
        onRetry={() => {
          void upstreamQuery.refetch();
        }}
      />
      {upstreamQuery.isPending ? (
        <div role="status" aria-label="Loading upstream">
          <Table>
            <TableBody>
              <SkeletonRows rows={8} columns={1} />
            </TableBody>
          </Table>
        </div>
      ) : null}
      {upstreamQuery.data !== undefined ? (
        <UpstreamDetailView
          key={upstreamQuery.data.id}
          workspaceId={workspace.workspaceId}
          upstream={upstreamQuery.data}
          canManage={canManageUpstreams(workspace.myRole)}
          upstreamsPath={upstreamsPath}
          buildAgentPath={(agentId) => buildAgentPath(workspace.slug, agentId)}
          renderToolsTab={renderToolsTab}
        />
      ) : null}
    </WorkspacePage>
  );
}
