import { TableRow } from "./table.tsx";

export interface ISkeletonRowsProps {
  readonly rows?: number;
  /** How many table columns each placeholder row spans. */
  readonly columns: number;
}

const BAR_WIDTHS = ["w-[96px]", "w-[160px]", "w-[200px]", "w-[120px]", "w-[240px]", "w-[72px]"];

export function SkeletonRows({ rows = 5, columns }: ISkeletonRowsProps) {
  return Array.from({ length: rows }, (_, row) => (
    <TableRow key={row}>
      <td colSpan={columns} className="p-0">
        <div aria-hidden="true" className="flex items-center gap-24 overflow-hidden px-16 py-12">
          {BAR_WIDTHS.map((width) => (
            <span
              key={width}
              className={`h-[8px] shrink-0 animate-pulse rounded-sm bg-bg-muted ${width}`}
            />
          ))}
        </div>
      </td>
    </TableRow>
  ));
}
