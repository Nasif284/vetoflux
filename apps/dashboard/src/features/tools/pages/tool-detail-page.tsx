import { useParams, useSearchParams } from "react-router";
import { useAllUpstreams } from "../../upstreams/index.ts";
import { canManageTools, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { BackLink } from "../components/back-link.tsx";
import { ErrorBanner } from "../components/error-banner.tsx";
import { ToolDetailView } from "../components/tool-detail-view.tsx";
import { ToolLoading } from "../components/tool-loading.tsx";
import { ToolNotFound } from "../components/tool-not-found.tsx";
import { FROM_GET_STARTED } from "../constants/tool-page-origin.ts";
import { useTool } from "../hooks/use-tool.ts";
import { isNotFound, mapLoadError } from "../messages/tools.messages.ts";
import { parseToolId } from "../validators/tool-id.schema.ts";

export interface IToolDetailPageProps {
  readonly buildToolsPath: (slug: string) => string;
  readonly buildReviewToolsPath: (slug: string) => string;
}

export function ToolDetailPage({ buildToolsPath, buildReviewToolsPath }: IToolDetailPageProps) {
  const workspace = useCurrentWorkspace();
  const params = useParams<{ toolId: string }>();
  const [searchParams] = useSearchParams();
  const toolId = parseToolId(params.toolId);
  const toolQuery = useTool(workspace.workspaceId, toolId);
  const upstreamsQuery = useAllUpstreams(workspace.workspaceId);
  const toolsPath = buildToolsPath(workspace.slug);

  if (toolId === null || isNotFound(toolQuery.error)) {
    return <ToolNotFound toolsPath={toolsPath} />;
  }

  const tool = toolQuery.data;
  const upstream = upstreamsQuery.data?.find(({ id }) => id === tool?.upstreamId);

  return (
    <WorkspacePage breadcrumb={{ section: "Tools", current: tool?.name ?? "Tool" }}>
      {/* Security: only one exact value counts, so the query never decides where the link goes. */}
      {searchParams.get("from") === FROM_GET_STARTED ? (
        <BackLink to={buildReviewToolsPath(workspace.slug)} label="Back to Get started" />
      ) : (
        <BackLink to={toolsPath} label="Tools" />
      )}
      <ErrorBanner
        error={toolQuery.isError ? mapLoadError(toolQuery.error, "Could not load tool") : null}
        onRetry={() => {
          void toolQuery.refetch();
        }}
      />
      {toolQuery.isPending ? <ToolLoading label="Loading tool" /> : null}
      {tool !== undefined ? (
        <ToolDetailView
          key={tool.id}
          workspaceId={workspace.workspaceId}
          tool={tool}
          upstreamName={upstream?.name ?? "—"}
          canManage={canManageTools(workspace.myRole)}
        />
      ) : null}
    </WorkspacePage>
  );
}
