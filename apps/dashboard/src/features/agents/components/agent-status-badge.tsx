import { Badge } from "../../../shared/ui/badge.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";

export interface IAgentStatusBadgeProps {
  readonly agent: IAgentSummary;
}

export function AgentStatusBadge({ agent }: IAgentStatusBadgeProps) {
  if (agent.archivedAt !== null) {
    return <Badge tone="neutral" label="Archived" showDot={false} />;
  }
  return agent.status === "active" ? (
    <Badge tone="approved" label="Active" />
  ) : (
    <Badge tone="held" label="Paused" />
  );
}
