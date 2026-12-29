import { Link } from "react-router";
import type { GrantedAgent } from "../interfaces/upstreams.interfaces.ts";
import { DetailRow } from "./detail-row.tsx";

export interface GrantedAgentListProps {
  readonly agents: readonly GrantedAgent[];
  readonly buildAgentPath: (agentId: string) => string;
}

export function GrantedAgentList({ agents, buildAgentPath }: GrantedAgentListProps) {
  return agents.map(({ agentId, agentName }) => (
    <DetailRow key={agentId} label={agentName}>
      <Link
        to={buildAgentPath(agentId)}
        aria-label={`Open grants of ${agentName}`}
        className="hover:underline"
      >
        Open grants
      </Link>
    </DetailRow>
  ));
}
