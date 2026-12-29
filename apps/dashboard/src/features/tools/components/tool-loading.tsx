import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { Table, TableBody } from "../../../shared/ui/table.tsx";

export interface ToolLoadingProps {
  readonly label: string;
}

export function ToolLoading({ label }: ToolLoadingProps) {
  return (
    <div role="status" aria-label={label} className="min-w-0 flex-1">
      <Table>
        <TableBody>
          <SkeletonRows rows={8} columns={1} />
        </TableBody>
      </Table>
    </div>
  );
}
