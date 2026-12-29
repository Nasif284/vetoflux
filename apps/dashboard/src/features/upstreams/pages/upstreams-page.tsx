import { useNavigate, useSearchParams } from "react-router";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { IconUpstreams } from "../../../shared/ui/icons/upstreams.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { canManageUpstreams, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { ErrorBanner } from "../components/error-banner.tsx";
import { Note } from "../components/note.tsx";
import { PageLinks } from "../components/page-links.tsx";
import { UpstreamKindFilter } from "../components/upstream-kind-filter.tsx";
import { UpstreamRow } from "../components/upstream-row.tsx";
import { UPSTREAMS_TABLE_COLUMNS, UpstreamsTable } from "../components/upstreams-table.tsx";
import { useUpstreams } from "../hooks/use-upstreams.ts";
import { mapLoadError } from "../messages/upstreams.messages.ts";
import { parseUpstreamKind } from "../validators/upstream-kind.schema.ts";

export interface IUpstreamsPageProps {
  readonly buildUpstreamPath: (slug: string, upstreamId: string) => string;
  readonly buildAddUpstreamPath: (slug: string) => string;
}

export function UpstreamsPage({ buildUpstreamPath, buildAddUpstreamPath }: IUpstreamsPageProps) {
  const workspace = useCurrentWorkspace();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const kind = parseUpstreamKind(searchParams.get("kind"));
  const upstreamsQuery = useUpstreams(
    workspace.workspaceId,
    kind,
    parseListPage(searchParams.get("page")),
  );

  const hasNoRows = upstreamsQuery.isSuccess && upstreamsQuery.data.meta.totalItems === 0;
  const isEmpty = hasNoRows && kind === null;
  const addButton = canManageUpstreams(workspace.myRole) ? (
    <Button
      icon={<IconPlus size={16} />}
      onClick={() => {
        void navigate(buildAddUpstreamPath(workspace.slug));
      }}
    >
      Add upstream
    </Button>
  ) : null;

  function renderList() {
    if (upstreamsQuery.isPending) {
      return (
        <div role="status" aria-label="Loading upstreams">
          <UpstreamsTable>
            <SkeletonRows columns={UPSTREAMS_TABLE_COLUMNS} />
          </UpstreamsTable>
        </div>
      );
    }
    if (upstreamsQuery.isError) {
      return (
        <ErrorBanner
          error={mapLoadError(upstreamsQuery.error, "Could not load upstreams")}
          onRetry={() => {
            void upstreamsQuery.refetch();
          }}
        />
      );
    }
    if (isEmpty) {
      return (
        <EmptyState
          icon={<IconUpstreams size={20} />}
          title="No upstreams yet"
          message="Connect an MCP server to start protecting calls."
          action={addButton}
        />
      );
    }
    if (hasNoRows) {
      return (
        <EmptyState
          icon={<IconUpstreams size={20} />}
          title="No upstreams of this kind"
          message="Choose All to see the others."
        />
      );
    }
    return (
      <>
        <UpstreamsTable>
          {upstreamsQuery.data.items.map((upstream) => (
            <UpstreamRow
              key={upstream.id}
              upstream={upstream}
              path={buildUpstreamPath(workspace.slug, upstream.id)}
            />
          ))}
        </UpstreamsTable>
        <PageLinks
          meta={upstreamsQuery.data.meta}
          onPageChange={(page) => {
            setSearchParams({
              ...(kind !== null ? { kind } : {}),
              ...(page > 1 ? { page: String(page) } : {}),
            });
          }}
        />
        <Note text="Agents reach an upstream only through a grant on the agent page. An upstream that still has grants can’t be archived." />
      </>
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Configure", current: "Upstreams" }}>
      <div className="flex w-full items-end gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h1 className="text-heading-1 text-text-primary">Upstreams</h1>
          <p className="text-body text-text-secondary">
            The MCP servers and model providers your agents reach through Vetoflux. Their
            credentials stay here; agents never see them.
          </p>
        </div>
        {isEmpty ? null : addButton}
      </div>
      {isEmpty ? null : (
        <UpstreamKindFilter
          kind={kind}
          onChange={(selected) => {
            setSearchParams(selected === null ? {} : { kind: selected }, { replace: true });
          }}
        />
      )}
      {renderList()}
    </WorkspacePage>
  );
}
