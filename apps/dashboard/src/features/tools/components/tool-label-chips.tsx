import { Chip } from "../../../shared/ui/chip.tsx";
import { TOOL_LABELS } from "../constants/tool-labels.ts";
import type { ToolLabels } from "../interfaces/tools.interfaces.ts";

export interface IToolLabelChipsProps {
  readonly labels: ToolLabels;
}

export function ToolLabelChips({ labels }: IToolLabelChipsProps) {
  return (
    <div className="flex flex-wrap gap-6">
      {TOOL_LABELS.map(({ field, chip }) =>
        chip !== undefined && labels[field] ? <Chip key={field} label={chip} /> : null,
      )}
    </div>
  );
}
