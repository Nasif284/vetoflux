import { formatDate } from "../../../shared/lib/format-date.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { AgentStatusBadge } from "./agent-status-badge.tsx";
import { PauseResumeButton } from "./pause-resume-button.tsx";

export interface IAgentHeaderProps {
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly isResuming: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onArchive: () => void;
}

export function AgentHeader({
  agent,
  canEdit,
  isResuming,
  onPause,
  onResume,
  onArchive,
}: IAgentHeaderProps) {
  const created = formatDate(agent.createdAt);

  return (
    <div className="flex w-full items-end gap-16">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex items-center gap-8">
          <h1 className="truncate text-heading-1 text-text-primary">{agent.name}</h1>
          <Badge label={agent.environment} showDot={false} />
          <AgentStatusBadge agent={agent} />
        </div>
        <p className="text-body wrap-anywhere text-text-secondary">
          {agent.description !== ""
            ? `${agent.description} · created on ${created}`
            : `Created on ${created}`}
        </p>
      </div>
      {canEdit ? (
        <>
          <PauseResumeButton
            status={agent.status}
            isResuming={isResuming}
            onPause={onPause}
            onResume={onResume}
          />
          <Button variant="ghost" onClick={onArchive}>
            Archive
          </Button>
        </>
      ) : null}
    </div>
  );
}
