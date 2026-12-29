import { Link } from "react-router";
import { formatMicros } from "../../../shared/lib/money.ts";
import { Badge } from "../../../shared/ui/badge.tsx";
import { TableCell, TableRow } from "../../../shared/ui/table.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";
import { AgentStatusBadge } from "./agent-status-badge.tsx";

export interface IAgentRowProps {
  readonly agent: IAgentSummary;
  readonly path: string;
}

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US");
const NO_CAP = "No cap";

export function AgentRow({ agent, path }: IAgentRowProps) {
  return (
    <TableRow>
      <TableCell type="custom" className="py-12">
        <div className="flex w-full max-w-[356px] flex-col items-start gap-4">
          <Link
            to={path}
            className="max-w-full truncate text-body-medium text-text-primary hover:underline"
          >
            {agent.name}
          </Link>
          {agent.description !== "" ? (
            <span className="w-full truncate text-small text-text-secondary">
              {agent.description}
            </span>
          ) : null}
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex">
          <Badge label={agent.environment} showDot={false} />
        </div>
      </TableCell>
      <TableCell type="custom" className="py-12">
        <div className="flex">
          <AgentStatusBadge agent={agent} />
        </div>
      </TableCell>
      <TableCell className="py-12">
        {agent.dailyBudgetMicros === null ? NO_CAP : formatMicros(agent.dailyBudgetMicros)}
      </TableCell>
      <TableCell className="py-12">
        {agent.maxCallsPerDay === null ? NO_CAP : NUMBER_FORMATTER.format(agent.maxCallsPerDay)}
      </TableCell>
    </TableRow>
  );
}
