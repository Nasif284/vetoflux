import { useNavigate, useSearchParams } from "react-router";
import { formatRecentDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconExternal } from "../../../shared/ui/icons/external.tsx";
import { IconServer } from "../../../shared/ui/icons/server.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import type { IToolsTabContext } from "../../upstreams/index.ts";
import { useCurrentWorkspace } from "../../workspaces/index.ts";
import { ALL_STATUSES, type StatusFilter, ToolStatuses } from "../constants/tool-statuses.ts";
import { useToolCounts } from "../hooks/use-tool-counts.ts";
import { useTools } from "../hooks/use-tools.ts";
import { mapLoadError } from "../messages/tools.messages.ts";
import { parseStatusFilter, toStatus } from "../validators/tools-filter.schema.ts";
import { ErrorBanner } from "./error-banner.tsx";
import { Note } from "./note.tsx";
import { PageLinks } from "./page-links.tsx";
import { ToolRow } from "./tool-row.tsx";
import { ToolStatusFilter } from "./tool-status-filter.tsx";
import { ToolsEmpty } from "./tools-empty.tsx";
import { ToolsLoading } from "./tools-loading.tsx";
import { ToolsTable } from "./tools-table.tsx";

export interface IUpstreamToolsTabProps extends IToolsTabContext {
  readonly buildToolsPath: (slug: string) => string;
  readonly buildToolPath: (slug: string, toolId: string) => string;
}

const STATUS_ORDER = [
  ALL_STATUSES,
  ToolStatuses.HELD,
  ToolStatuses.ACTIVE,
  ToolStatuses.DISABLED,
] as const;

function lastSyncText(lastSyncedAt: string | null): string {
  return lastSyncedAt === null
    ? "Never synced"
    : `Last sync ${formatRecentDate(lastSyncedAt).replace(/^[TY]/, (day) => day.toLowerCase())}`;
}

export function UpstreamToolsTab({
  upstreamId,
  lastSyncedAt,
  isSyncing,
  onSync,
  buildToolsPath,
  buildToolPath,
}: IUpstreamToolsTabProps) {
  const { workspaceId, slug } = useCurrentWorkspace();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const status = parseStatusFilter(searchParams.get("status"), ALL_STATUSES);
  const counts = useToolCounts(workspaceId, upstreamId);
  const toolsQuery = useTools(
    workspaceId,
    { status: toStatus(status), upstreamId },
    parseListPage(searchParams.get("page")),
  );
  const hasNoTools =
    status === ALL_STATUSES && toolsQuery.isSuccess && toolsQuery.data.meta.totalItems === 0;

  function toSearch(nextStatus: StatusFilter, page = 1) {
    return {
      tab: "tools",
      ...(nextStatus !== ALL_STATUSES ? { status: nextStatus } : {}),
      ...(page > 1 ? { page: String(page) } : {}),
    };
  }

  function changeStatus(nextStatus: StatusFilter): void {
    setSearchParams(toSearch(nextStatus), { replace: true });
  }

  function renderList() {
    if (toolsQuery.isPending) {
      return <ToolsLoading variant="upstream" />;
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
    if (hasNoTools) {
      return (
        <EmptyState
          icon={<IconServer size={20} />}
          title={lastSyncedAt === null ? "No tools yet" : "This server has no tools"}
          message={
            lastSyncedAt === null
              ? "Sync this upstream to read its tools. Each new tool is held until someone reviews it."
              : "The last sync found nothing. Add tools on the server, then sync again."
          }
          action={
            onSync !== undefined ? (
              <Button disabled={isSyncing} onClick={onSync}>
                {isSyncing ? "Syncing…" : "Sync tools now"}
              </Button>
            ) : undefined
          }
        />
      );
    }
    if (toolsQuery.data.meta.totalItems === 0) {
      return (
        <ToolsEmpty
          status={status}
          onShowAll={() => {
            changeStatus(ALL_STATUSES);
          }}
        />
      );
    }
    return (
      <>
        <ToolsTable variant="upstream">
          {toolsQuery.data.items.map((tool) => (
            <ToolRow
              key={tool.id}
              tool={tool}
              path={buildToolPath(slug, tool.id)}
              lastSeen={formatRecentDate(tool.lastSeenAt)}
            />
          ))}
        </ToolsTable>
        <PageLinks
          meta={toolsQuery.data.meta}
          onPageChange={(page) => {
            setSearchParams(toSearch(status, page));
          }}
        />
        <Note text="No agent can call a held tool until someone reviews it. Open one to read its definition." />
      </>
    );
  }

  return (
    <div className="flex w-full flex-col gap-24">
      <div className="flex w-full items-center gap-12">
        {hasNoTools ? null : (
          <ToolStatusFilter
            order={STATUS_ORDER}
            counts={counts}
            status={status}
            onChange={changeStatus}
          />
        )}
        <div className="flex-1" />
        <span className="text-small text-text-tertiary">{lastSyncText(lastSyncedAt)}</span>
        {hasNoTools ? null : (
          <Button
            variant="secondary"
            size="sm"
            icon={<IconExternal size={14} />}
            onClick={() => {
              const search = new URLSearchParams({ status, upstream: upstreamId });
              void navigate(`${buildToolsPath(slug)}?${search.toString()}`);
            }}
          >
            Open in Tools
          </Button>
        )}
      </div>
      {renderList()}
    </div>
  );
}
