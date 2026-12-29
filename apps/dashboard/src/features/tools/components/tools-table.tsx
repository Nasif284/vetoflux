import type { ReactNode } from "react";
import {
  Table,
  TableBody,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";

export interface IToolsTableProps {
  /** `workspace` names the upstream of each tool; `upstream` says when it was last seen. */
  readonly variant: "workspace" | "upstream";
  /** The rows: tools, or placeholders while they load. */
  readonly children: ReactNode;
}

export const TOOLS_TABLE_COLUMNS = 5;

export function ToolsTable({ variant, children }: IToolsTableProps) {
  const isWorkspace = variant === "workspace";

  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell className="w-[230px]">Tool</TableHeaderCell>
          {isWorkspace ? <TableHeaderCell className="w-[160px]">Upstream</TableHeaderCell> : null}
          <TableHeaderCell className="w-[330px]">Labels</TableHeaderCell>
          <TableHeaderCell className="w-[250px]">Status</TableHeaderCell>
          <TableHeaderCell className={isWorkspace ? "w-[164px]" : "w-[180px]"}>
            Labels set by
          </TableHeaderCell>
          {isWorkspace ? null : <TableHeaderCell className="w-[144px]">Last seen</TableHeaderCell>}
        </TableRow>
      </TableHead>
      <TableBody>{children}</TableBody>
    </Table>
  );
}
