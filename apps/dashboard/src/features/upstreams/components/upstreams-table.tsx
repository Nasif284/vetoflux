import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";

export interface UpstreamsTableProps {
  /** The rows: upstreams, or placeholders while they load. */
  readonly children: ReactNode;
}

export const UPSTREAMS_TABLE_COLUMNS = 5;

export function UpstreamsTable({ children }: UpstreamsTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[260px]">Upstream</TableHeaderCell>
          <TableHeaderCell className="w-[200px]">Kind</TableHeaderCell>
          <TableHeaderCell className="w-[400px]">Address</TableHeaderCell>
          <TableHeaderCell className="w-[130px]">Status</TableHeaderCell>
          <TableHeaderCell className="w-[144px]">Last synced</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
