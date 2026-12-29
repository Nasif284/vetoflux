import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";

export interface IAgentKeysTableProps {
  /** The rows: keys, or placeholders while they load. */
  readonly children: ReactNode;
}

export const AGENT_KEYS_TABLE_COLUMNS = 7;

export function AgentKeysTable({ children }: IAgentKeysTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[250px]">Key</TableHeaderCell>
          <TableHeaderCell className="w-[90px]">Mode</TableHeaderCell>
          <TableHeaderCell className="w-[210px]">Created</TableHeaderCell>
          <TableHeaderCell className="w-[170px]">Last used</TableHeaderCell>
          <TableHeaderCell className="w-[120px]">Expires</TableHeaderCell>
          <TableHeaderCell className="w-[140px]">Status</TableHeaderCell>
          <TableHeaderCell>
            <span className="sr-only">Actions</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
