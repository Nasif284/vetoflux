import { useState } from "react";
import { useSearchParams } from "react-router";
import { parseListPage } from "../../../shared/validators/list-page.schema.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { EmptyState } from "../../../shared/ui/empty-state.tsx";
import { IconAgents } from "../../../shared/ui/icons/agents.tsx";
import { IconPlus } from "../../../shared/ui/icons/plus.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { canManageAgents, useCurrentWorkspace, WorkspacePage } from "../../workspaces/index.ts";
import { AgentRow } from "../components/agent-row.tsx";
import { AGENTS_TABLE_COLUMNS, AgentsTable } from "../components/agents-table.tsx";
import { CreateAgentDialog } from "../components/create-agent-dialog.tsx";
import { ErrorBanner } from "../components/error-banner.tsx";
import { Note } from "../components/note.tsx";
import { PageLinks } from "../components/page-links.tsx";
import { useAgents } from "../hooks/use-agents.ts";
import { mapLoadError } from "../messages/agents.messages.ts";

export interface IAgentsPageProps {
  readonly buildAgentPath: (slug: string, agentId: string) => string;
}

export function AgentsPage({ buildAgentPath }: IAgentsPageProps) {
  const workspace = useCurrentWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const agentsQuery = useAgents(workspace.workspaceId, parseListPage(searchParams.get("page")));
  const [createOpen, setCreateOpen] = useState(false);

  const isEmpty = agentsQuery.isSuccess && agentsQuery.data.meta.totalItems === 0;
  const createButton = canManageAgents(workspace.myRole) ? (
    <Button
      icon={<IconPlus size={16} />}
      onClick={() => {
        setCreateOpen(true);
      }}
    >
      Create agent
    </Button>
  ) : null;

  function renderList() {
    if (agentsQuery.isPending) {
      return (
        <div role="status" aria-label="Loading agents">
          <AgentsTable>
            <SkeletonRows columns={AGENTS_TABLE_COLUMNS} />
          </AgentsTable>
        </div>
      );
    }
    if (agentsQuery.isError) {
      return (
        <ErrorBanner
          error={mapLoadError(agentsQuery.error, "Could not load agents")}
          onRetry={() => {
            void agentsQuery.refetch();
          }}
        />
      );
    }
    if (isEmpty) {
      return (
        <EmptyState
          icon={<IconAgents size={20} />}
          title="No agents yet"
          message="Create one for each AI application in your code. Then make its key and choose what it can reach."
          action={createButton}
        />
      );
    }
    return (
      <>
        <AgentsTable>
          {agentsQuery.data.items.map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              path={buildAgentPath(workspace.slug, agent.id)}
            />
          ))}
        </AgentsTable>
        <PageLinks
          meta={agentsQuery.data.meta}
          onPageChange={(page) => {
            setSearchParams(page > 1 ? { page: String(page) } : {});
          }}
        />
        <Note text="Daily budgets count only model calls routed through Vetoflux. Budgets and call limits reset at midnight in the workspace time zone." />
      </>
    );
  }

  return (
    <WorkspacePage breadcrumb={{ section: "Configure", current: "Agents" }}>
      <div className="flex w-full items-end gap-16">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h1 className="text-heading-1 text-text-primary">Agents</h1>
          <p className="text-body text-text-secondary">
            Each AI application in your code is one agent, with its own keys, grants and limits.
          </p>
        </div>
        {isEmpty ? null : createButton}
      </div>
      {renderList()}
      {createOpen ? (
        <CreateAgentDialog
          workspaceId={workspace.workspaceId}
          onClose={() => {
            setCreateOpen(false);
          }}
        />
      ) : null}
    </WorkspacePage>
  );
}
