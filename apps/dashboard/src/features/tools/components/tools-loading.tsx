import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import { TOOLS_TABLE_COLUMNS, ToolsTable, type IToolsTableProps } from "./tools-table.tsx";

export type ToolsLoadingProps = Pick<IToolsTableProps, "variant">;

export function ToolsLoading({ variant }: ToolsLoadingProps) {
  return (
    <div role="status" aria-label="Loading tools">
      <ToolsTable variant={variant}>
        <SkeletonRows columns={TOOLS_TABLE_COLUMNS} />
      </ToolsTable>
    </div>
  );
}
