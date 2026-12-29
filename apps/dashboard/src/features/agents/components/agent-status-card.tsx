import { Card } from "../../../shared/ui/card.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { PauseResumeButton } from "./pause-resume-button.tsx";

export interface IAgentStatusCardProps {
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly isResuming: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
}

const STATUS_COPY = {
  active: {
    summary: "Active · calls are checked and forwarded",
    help: "Pausing blocks every call from this agent once the change reaches the gateway. Resume at any time; keys and grants are kept.",
  },
  paused: {
    summary: "Paused · every call is blocked",
    help: "Resuming lets calls through again once the change reaches the gateway. Keys, grants and limits were kept.",
  },
} as const;

export function AgentStatusCard({
  agent,
  canEdit,
  isResuming,
  onPause,
  onResume,
}: IAgentStatusCardProps) {
  const copy = STATUS_COPY[agent.status];

  return (
    <Card title="Status" description={copy.summary}>
      <p className="text-small text-text-secondary">
        {canEdit ? copy.help : "Only owners and admins can change this agent."}
      </p>
      {canEdit ? (
        <div className="flex">
          <PauseResumeButton
            size="sm"
            status={agent.status}
            isResuming={isResuming}
            onPause={onPause}
            onResume={onResume}
          />
        </div>
      ) : null}
    </Card>
  );
}
