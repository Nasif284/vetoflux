import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";

export interface AgentGrantsTableProps {
  readonly children: ReactNode;
}

export function AgentGrantsTable({ children }: AgentGrantsTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[230px]">Upstream</TableHeaderCell>
          <TableHeaderCell className="w-[150px]">Kind</TableHeaderCell>
          <TableHeaderCell className="w-[420px]">Access</TableHeaderCell>
          <TableHeaderCell className="w-[160px]">Updated</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
