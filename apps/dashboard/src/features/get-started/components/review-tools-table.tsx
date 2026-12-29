import { Button } from "../../../shared/ui/button.tsx";
import { SkeletonRows } from "../../../shared/ui/skeleton-rows.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "../../../shared/ui/table.tsx";
import { PageLinks, ToolStatusBadge, ToolStatuses, type useTools } from "../../tools/index.ts";

export interface IReviewToolsTableProps {
  /** Undefined while the tools load. */
  readonly toolsPage: ReturnType<typeof useTools>["data"];
  readonly onOpenTool: (toolId: string) => void;
  readonly onPageChange: (page: number) => void;
}

const COLUMNS = 3;

export function ReviewToolsTable({ toolsPage, onOpenTool, onPageChange }: IReviewToolsTableProps) {
  const rows = toolsPage?.items.map(({ id, name, status }) => {
    // Security: a held tool is only opened here; it is approved on the page with its definition.
    const action = status === ToolStatuses.HELD ? "Review" : "Open";
    return (
      <TableRow key={id}>
        <TableCell type="custom" className="py-12 align-top">
          <span className="font-mono text-mono wrap-anywhere text-text-primary">{name}</span>
        </TableCell>
        <TableCell type="custom" className="py-12 align-top">
          <ToolStatusBadge status={status} />
        </TableCell>
        <TableCell type="custom" className="py-12 align-top">
          <Button
            variant="secondary"
            size="sm"
            ariaLabel={`${action} ${name}`}
            onClick={() => {
              onOpenTool(id);
            }}
          >
            {action}
          </Button>
        </TableCell>
      </TableRow>
    );
  });

  return (
    <>
      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Tool</TableHeaderCell>
            <TableHeaderCell className="w-[200px]">Status</TableHeaderCell>
            <TableHeaderCell className="w-[110px]">
              <span className="sr-only">Action</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>{rows ?? <SkeletonRows columns={COLUMNS} />}</TableBody>
      </Table>
      {toolsPage !== undefined ? (
        <>
          <PageLinks meta={toolsPage.meta} onPageChange={onPageChange} />
          <p className="text-small text-text-tertiary">
            {`Showing ${String(toolsPage.items.length)} of ${String(toolsPage.meta.totalItems)} ${toolsPage.meta.totalItems === 1 ? "tool" : "tools"}. Review opens the tool’s own page, with a link back to Get started.`}
          </p>
        </>
      ) : null}
    </>
  );
}
