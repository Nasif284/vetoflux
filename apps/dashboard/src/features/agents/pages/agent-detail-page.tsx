import { useId, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { formatDate } from "../../../shared/lib/format-date.ts";
import { Banner } from "../../../shared/ui/banner.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { TabPanel, Tabs } from "../../../shared/ui/tabs.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { canManageAgents, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { AgentGrantsTab } from "../components/agent-grants-tab.tsx";
import { AgentHeader } from "../components/agent-header.tsx";
import { AgentKeysTab } from "../components/agent-keys-tab.tsx";
import { AgentNotFound } from "../components/agent-not-found.tsx";
import { AgentOverviewTab } from "../components/agent-overview-tab.tsx";
import { ArchiveAgentDialog } from "../components/archive-agent-dialog.tsx";
import { BackLink } from "../components/back-link.tsx";
import { EditDetailsDialog } from "../components/edit-details-dialog.tsx";
import { ErrorBanner } from "../components/error-banner.tsx";
import { PauseAgentDialog } from "../components/pause-agent-dialog.tsx";
import { AGENT_TAB_ITEMS, type AgentTab, AgentTabs } from "../constants/agent-tabs.ts";
import { useAgent } from "../hooks/use-agent.ts";
import { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { IAgentDetail } from "../interfaces/agents.interfaces.ts";
import { isNotFound, mapAgentWriteError, mapLoadError } from "../messages/agents.messages.ts";
import { parseAgentId } from "../validators/agent-id.schema.ts";
import { parseAgentTab } from "../validators/agent-tab.schema.ts";

export interface IAgentDetailPageProps {
  readonly buildAgentsPath: (slug: string) => string;
  readonly buildUpstreamPath: (slug: string, upstreamId: string) => string;
}

export function AgentDetailPage({ buildAgentsPath, buildUpstreamPath }: IAgentDetailPageProps) {
  const workspace = useCurrentWorkspace();
  const params = useParams<{ agentId: string }>();
  const agentId = parseAgentId(params.agentId);
  const agentQuery = useAgent(workspace.workspaceId, agentId);
  const agentsPath = buildAgentsPath(workspace.slug);

  if (agentId === null || isNotFound(agentQuery.error)) {
    return <AgentNotFound agentsPath={agentsPath} />;
  }

  const loadError = agentQuery.isError
    ? mapLoadError(agentQuery.error, "Could not load agent")
    : null;

  return (
    <WorkspacePage breadcrumb={{ section: "Agents", current: agentQuery.data?.name ?? "Agent" }}>
      <BackLink to={agentsPath} label="Agents" />
      <ErrorBanner
        error={loadError}
        onRetry={() => {
          void agentQuery.refetch();
        }}
      />
      {agentQuery.isPending ? (
        <div role="status" aria-label="Loading agent">
          <Table>
            <TableBody>
              <SkeletonRows rows={8} columns={1} />
            </TableBody>
          </Table>
        </div>
      ) : null}
      {agentQuery.data !== undefined ? (
        <AgentDetailView
          key={agentQuery.data.id}
          workspaceId={workspace.workspaceId}
          agent={agentQuery.data}
          canManage={canManageAgents(workspace.myRole)}
          agentsPath={agentsPath}
          buildUpstreamPath={(upstreamId) => buildUpstreamPath(workspace.slug, upstreamId)}
        />
      ) : null}
    </WorkspacePage>
  );
}

interface IAgentDetailViewProps {
  readonly workspaceId: string;
  readonly agent: IAgentDetail;
  readonly canManage: boolean;
  readonly agentsPath: string;
  readonly buildUpstreamPath: (upstreamId: string) => string;
}

type OpenDialog = "none" | "pause" | "archive" | "details";

function AgentDetailView({
  workspaceId,
  agent,
  canManage,
  agentsPath,
  buildUpstreamPath,
}: IAgentDetailViewProps) {
  const tabsId = useId();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const resumeAgent = useUpdateAgent(workspaceId, agent.id);
  const limitsUpdate = useUpdateAgent(workspaceId, agent.id);
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const [notice, setNotice] = useState<IDisplayError | null>(null);

  const activeTab = parseAgentTab(searchParams.get("tab"));
  const canEdit = canManage && agent.archivedAt === null;

  function open(dialog: OpenDialog): void {
    setNotice(null);
    setOpenDialog(dialog);
  }

  function closeDialog(): void {
    setOpenDialog("none");
  }

  function selectTab(tab: AgentTab): void {
    setNotice(null);
    setSearchParams({ tab }, { replace: true });
  }

  function resume(): void {
    setNotice(null);
    resumeAgent.mutate(
      { version: agent.version, status: "active" },
      {
        onError: (error) => {
          setNotice(mapAgentWriteError(error));
        },
      },
    );
  }

  const statusActions = {
    canEdit,
    isResuming: resumeAgent.isPending,
    onPause: () => {
      open("pause");
    },
    onResume: resume,
  };

  return (
    <>
      <AgentHeader
        {...statusActions}
        agent={agent}
        onArchive={() => {
          open("archive");
        }}
      />
      <Tabs
        idPrefix={tabsId}
        label="Agent sections"
        items={AGENT_TAB_ITEMS.map((item) =>
          item.id === AgentTabs.GRANTS ? { ...item, count: agent.grants.length } : item,
        )}
        activeId={activeTab}
        onSelect={selectTab}
      />
      {agent.archivedAt !== null ? (
        <Banner
          tone="neutral"
          title={`Archived on ${formatDate(agent.archivedAt)}`}
          message="Its keys are revoked. This page is read-only."
        />
      ) : null}
      <ErrorBanner error={notice} />
      <TabPanel idPrefix={tabsId} activeId={activeTab}>
        {activeTab === AgentTabs.OVERVIEW ? (
          <AgentOverviewTab
            {...statusActions}
            limitsUpdate={limitsUpdate}
            agent={agent}
            onEditDetails={() => {
              open("details");
            }}
            onNotice={setNotice}
          />
        ) : null}
        {activeTab === AgentTabs.KEYS ? (
          <AgentKeysTab
            workspaceId={workspaceId}
            agent={agent}
            canEdit={canEdit}
            page={parseListPage(searchParams.get("page"))}
            onPageChange={(page) => {
              setSearchParams({ tab: activeTab, ...(page > 1 ? { page: String(page) } : {}) });
            }}
            onNotice={setNotice}
          />
        ) : null}
        {activeTab === AgentTabs.GRANTS ? (
          <AgentGrantsTab
            workspaceId={workspaceId}
            agent={agent}
            canEdit={canEdit}
            buildUpstreamPath={buildUpstreamPath}
            onNotice={setNotice}
          />
        ) : null}
      </TabPanel>
      {openDialog === "pause" ? (
        <PauseAgentDialog workspaceId={workspaceId} agent={agent} onClose={closeDialog} />
      ) : null}
      {openDialog === "details" ? (
        <EditDetailsDialog workspaceId={workspaceId} agent={agent} onClose={closeDialog} />
      ) : null}
      {openDialog === "archive" ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={agent}
          onClose={closeDialog}
          onArchived={() => {
            void navigate(agentsPath);
          }}
        />
      ) : null}
    </>
  );
}
