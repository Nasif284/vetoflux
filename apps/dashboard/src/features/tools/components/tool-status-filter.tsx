import { Segmented } from "../../../shared/ui/segmented.tsx";
import { STATUS_FILTER_LABELS, type StatusFilter } from "../constants/tool-statuses.ts";
import type { ToolCounts } from "../hooks/use-tool-counts.ts";

export interface IToolStatusFilterProps {
  readonly order: readonly StatusFilter[];
  readonly counts: ToolCounts;
  readonly status: StatusFilter;
  readonly onChange: (status: StatusFilter) => void;
}

export function ToolStatusFilter({ order, counts, status, onChange }: IToolStatusFilterProps) {
  return (
    <Segmented
      label="Status"
      items={order.map((id) => {
        const count = counts[id];
        const label = STATUS_FILTER_LABELS[id];
        return { id, label: count === undefined ? label : `${label} · ${String(count)}` };
      })}
      activeId={status}
      onSelect={onChange}
    />
  );
}
