import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";

export interface IAgentsTableProps {
  /** The rows: agents, or placeholders while they load. */
  readonly children: ReactNode;
}

export const AGENTS_TABLE_COLUMNS = 5;

export function AgentsTable({ children }: IAgentsTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[380px]">Agent</TableHeaderCell>
          <TableHeaderCell className="w-[150px]">Environment</TableHeaderCell>
          <TableHeaderCell className="w-[140px]">Status</TableHeaderCell>
          <TableHeaderCell className="w-[230px]">Daily budget</TableHeaderCell>
          <TableHeaderCell className="w-[234px]">Calls per day</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
