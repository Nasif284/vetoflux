import { Card } from "../../../shared/ui/card.tsx";
import type { GrantedAgent } from "../interfaces/upstreams.interfaces.ts";
import { GrantedAgentList } from "./granted-agent-list.tsx";

export interface UpstreamAgentsCardProps {
  readonly agents: readonly GrantedAgent[];
  readonly buildAgentPath: (agentId: string) => string;
}

function agentCountText(count: number): string {
  if (count === 0) {
    return "No agent can reach this upstream";
  }
  return count === 1
    ? "1 agent can reach this upstream"
    : `${String(count)} agents can reach this upstream`;
}

export function UpstreamAgentsCard({ agents, buildAgentPath }: UpstreamAgentsCardProps) {
  return (
    <Card title="Agents with a grant" description={agentCountText(agents.length)}>
      <GrantedAgentList agents={agents} buildAgentPath={buildAgentPath} />
    </Card>
  );
}
