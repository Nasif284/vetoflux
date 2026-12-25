import { useId, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";
import { TabPanel, Tabs } from "../../../shared/ui/tabs.tsx";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { canManageAgents, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { AgentHeader } from "../components/agent-header.tsx";
import { AgentKeysTab } from "../components/agent-keys-tab.tsx";
import { AgentNotFound } from "../components/agent-not-found.tsx";
import { AgentOverviewTab } from "../components/agent-overview-tab.tsx";
import { BackLink } from "../components/back-link.tsx";
import { EditDetailsDialog } from "../components/edit-details-dialog.tsx";
import { ErrorBanner } from "../components/error-banner.tsx";
import { PauseAgentDialog } from "../components/pause-agent-dialog.tsx";
import { AGENT_TAB_ITEMS, type AgentTab, AgentTabs } from "../constants/agent-tabs.ts";
import { useAgent } from "../hooks/use-agent.ts";
import { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { AgentSummary } from "../interfaces/agents.interfaces.ts";
import { isNotFound, mapAgentWriteError, mapLoadError } from "../messages/agents.messages.ts";
import { parseAgentId } from "../validators/agent-id.schema.ts";
import { parseAgentTab } from "../validators/agent-tab.schema.ts";

export interface AgentDetailPageProps {
  readonly buildAgentsPath: (slug: string) => string;
}

export function AgentDetailPage({ buildAgentsPath }: AgentDetailPageProps) {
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
        <AgentDetail
          key={agentQuery.data.id}
          workspaceId={workspace.workspaceId}
          agent={agentQuery.data}
          canManage={canManageAgents(workspace.myRole)}
        />
      ) : null}
    </WorkspacePage>
  );
}

interface AgentDetailProps {
  readonly workspaceId: string;
  readonly agent: AgentSummary;
  readonly canManage: boolean;
}

type OpenDialog = "none" | "pause" | "details";

function AgentDetail({ workspaceId, agent, canManage }: AgentDetailProps) {
  const tabsId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const resumeAgent = useUpdateAgent(workspaceId, agent.id);
  const [openDialog, setOpenDialog] = useState<OpenDialog>("none");
  const [notice, setNotice] = useState<DisplayError | null>(null);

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
      <AgentHeader {...statusActions} agent={agent} />
      <Tabs
        idPrefix={tabsId}
        label="Agent sections"
        items={AGENT_TAB_ITEMS}
        activeId={activeTab}
        onSelect={selectTab}
      />
      <ErrorBanner error={notice} />
      <TabPanel idPrefix={tabsId} activeId={activeTab}>
        {activeTab === AgentTabs.OVERVIEW ? (
          <AgentOverviewTab
            {...statusActions}
            workspaceId={workspaceId}
            agent={agent}
            onEditDetails={() => {
              open("details");
            }}
            onNotice={setNotice}
          />
        ) : (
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
        )}
      </TabPanel>
      {openDialog === "pause" ? (
        <PauseAgentDialog workspaceId={workspaceId} agent={agent} onClose={closeDialog} />
      ) : null}
      {openDialog === "details" ? (
        <EditDetailsDialog workspaceId={workspaceId} agent={agent} onClose={closeDialog} />
      ) : null}
    </>
  );
}
