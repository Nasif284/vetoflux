import { useSearchParams } from "react-router";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { parseUpstreamId, useAllUpstreams } from "../../upstreams/index.ts";
import { useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { ErrorBanner } from "../components/error-banner.tsx";
import { Note } from "../components/note.tsx";
import { PageLinks } from "../components/page-links.tsx";
import { ToolRow } from "../components/tool-row.tsx";
import { ToolStatusFilter } from "../components/tool-status-filter.tsx";
import { ToolsEmpty } from "../components/tools-empty.tsx";
import { ToolsLoading } from "../components/tools-loading.tsx";
import { ToolsTable } from "../components/tools-table.tsx";
import { UpstreamFilter } from "../components/upstream-filter.tsx";
import { ALL_STATUSES, type StatusFilter, ToolStatuses } from "../constants/tool-statuses.ts";
import { useToolCounts } from "../hooks/use-tool-counts.ts";
import { useTools } from "../hooks/use-tools.ts";
import { mapLoadError } from "../messages/tools.messages.ts";
import { parseStatusFilter, toStatus } from "../validators/tools-filter.schema.ts";

export interface IToolsPageProps {
  readonly buildToolPath: (slug: string, toolId: string) => string;
}

const STATUS_ORDER = [
  ToolStatuses.HELD,
  ToolStatuses.ACTIVE,
  ToolStatuses.DISABLED,
  ALL_STATUSES,
] as const;
const DEFAULT_STATUS = ToolStatuses.HELD;

function toSearch(status: StatusFilter, upstreamId: string | null, page = 1) {
  return {
    ...(status !== DEFAULT_STATUS ? { status } : {}),
    ...(upstreamId !== null ? { upstream: upstreamId } : {}),
    ...(page > 1 ? { page: String(page) } : {}),
  };
}

export function ToolsPage({ buildToolPath }: IToolsPageProps) {
  const { workspaceId, slug } = useCurrentWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = parseStatusFilter(searchParams.get("status"), DEFAULT_STATUS);
  const upstreamId = parseUpstreamId(searchParams.get("upstream") ?? undefined);
  const upstreamsQuery = useAllUpstreams(workspaceId);
  const counts = useToolCounts(workspaceId, upstreamId);
  const toolsQuery = useTools(
    workspaceId,
    { status: toStatus(status), upstreamId },
    parseListPage(searchParams.get("page")),
  );

  function changeFilter(nextStatus: StatusFilter, nextUpstreamId: string | null): void {
    setSearchParams(toSearch(nextStatus, nextUpstreamId), { replace: true });
  }

  function upstreamName(id: string): string {
    return upstreamsQuery.data?.find((upstream) => upstream.id === id)?.name ?? "—";
  }

  function renderList() {
    if (toolsQuery.isPending) {
      return <ToolsLoading variant="workspace" />;
    }
    if (toolsQuery.isError) {
      return (
        <ErrorBanner
          error={mapLoadError(toolsQuery.error, "Could not load tools")}
          onRetry={() => {
            void toolsQuery.refetch();
          }}
        />
      );
    }
    if (toolsQuery.data.meta.totalItems === 0) {
      return (
        <ToolsEmpty
          status={status}
          onShowAll={() => {
            changeFilter(ALL_STATUSES, upstreamId);
          }}
        />
      );
    }
    return (
      <>
        <ToolsTable variant="workspace">
          {toolsQuery.data.items.map((tool) => (
            <ToolRow
              key={tool.id}
              tool={tool}
              path={buildToolPath(slug, tool.id)}
              upstreamName={upstreamName(tool.upstreamId)}
            />
          ))}
        </ToolsTable>
        <PageLinks
          meta={toolsQuery.data.meta}
          onPageChange={(page) => {
            setSearchParams(toSearch(status, upstreamId, page));
          }}
        />
        <Note
          text={
            status === ToolStatuses.HELD
              ? "New tools are held until their first review, and changed tools until someone approves the new definition. Agents calling them get -32005 VF_TOOL_HELD."
              : "Labels apply to the whole workspace; which agent may call a tool is set by its grant."
          }
        />
      </>
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Configure", current: "Tools" }}>
      <div className="flex w-full flex-col gap-4">
        <h1 className="text-heading-1 text-text-primary">Tools</h1>
        <p className="text-body text-text-secondary">
          Every tool across your upstreams. No agent can call a held tool until someone reviews it.
        </p>
      </div>
      <div className="flex w-full items-end gap-12">
        <UpstreamFilter
          upstreams={upstreamsQuery.data}
          upstreamId={upstreamId}
          onChange={(selected) => {
            changeFilter(status, selected);
          }}
        />
        <div className="flex shrink-0">
          <ToolStatusFilter
            order={STATUS_ORDER}
            counts={counts}
            status={status}
            onChange={(selected) => {
              changeFilter(selected, upstreamId);
            }}
          />
        </div>
      </div>
      {renderList()}
    </WorkspacePage>
  );
}
