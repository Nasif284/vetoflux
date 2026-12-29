import { Badge } from "../../../shared/ui/badge.tsx";
import { Chip } from "../../../shared/ui/chip.tsx";
import { TOOL_LABELS } from "../constants/tool-labels.ts";
import { STATUS_LABELS, ToolStatuses } from "../constants/tool-statuses.ts";
import type { IToolSummary } from "../interfaces/tools.interfaces.ts";

export interface IToolMarksProps {
  readonly id: string;
  readonly tool: IToolSummary;
}

const MAX_MARKS = 2;

/** The status and labels of a tool on one narrow line; many labels become a number. */
export function ToolMarks({ id, tool }: IToolMarksProps) {
  const isActive = tool.status === ToolStatuses.ACTIVE;
  const chips = TOOL_LABELS.flatMap(({ field, chip }) =>
    chip !== undefined && tool.labels[field] ? [chip] : [],
  );
  const room = isActive ? MAX_MARKS : MAX_MARKS - 1;
  const shownChips = chips.length > room ? [`${String(chips.length)} labels`] : chips;

  return (
    <span id={id} className="flex shrink-0 items-center gap-8">
      {isActive ? null : (
        <Badge
          tone={tool.status === ToolStatuses.HELD ? "held" : "neutral"}
          label={STATUS_LABELS[tool.status]}
          showDot={false}
        />
      )}
      {shownChips.map((chip) => (
        <Chip key={chip} label={chip} />
      ))}
    </span>
  );
}
