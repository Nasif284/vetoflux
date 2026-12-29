import { Badge } from "../../../shared/ui/badge.tsx";
import { Button } from "../../../shared/ui/button.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import type { IAgentKeySummary } from "../../agents/index.ts";

export interface IActiveKeysTableProps {
  readonly keys: readonly IAgentKeySummary[];
  readonly onManage: () => void;
}

export function ActiveKeysTable({ keys, onManage }: IActiveKeysTableProps) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Key</TableHeaderCell>
          <TableHeaderCell className="w-[200px]">Status</TableHeaderCell>
          <TableHeaderCell className="w-[110px]">
            <span className="sr-only">Action</span>
          </TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {keys.map(({ id, keyPrefix }) => (
          <TableRow key={id}>
            <TableCell type="custom" className="py-12 align-top">
              <span className="font-mono text-mono text-text-primary">{`${keyPrefix}…`}</span>
            </TableCell>
            <TableCell type="custom" className="py-12 align-top">
              <Badge tone="approved" label="Active" showDot={false} />
            </TableCell>
            <TableCell type="custom" className="py-12 align-top">
              <Button
                variant="secondary"
                size="sm"
                ariaLabel={`Manage ${keyPrefix}…`}
                onClick={onManage}
              >
                Manage
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
