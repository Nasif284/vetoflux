import { Badge } from "../../../shared/ui/badge.tsx";
import type { AgentSummary } from "../interfaces/agents.interfaces.ts";

export interface AgentStatusBadgeProps {
  readonly agent: AgentSummary;
}

export function AgentStatusBadge({ agent }: AgentStatusBadgeProps) {
  if (agent.archivedAt !== null) {
    return <Badge tone="neutral" label="Archived" showDot={false} />;
  }
  return agent.status === "active" ? (
    <Badge tone="approved" label="Active" />
  ) : (
    <Badge tone="held" label="Paused" />
  );
}
