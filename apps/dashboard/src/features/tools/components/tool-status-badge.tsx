import { Badge, type BadgeTone } from "../../../shared/ui/badge.tsx";
import { STATUS_LABELS, ToolStatuses } from "../constants/tool-statuses.ts";
import type { ToolStatus } from "../interfaces/tools.interfaces.ts";

export interface IToolStatusBadgeProps {
  readonly status: ToolStatus;
}

const STATUS_TONES: Record<ToolStatus, BadgeTone> = {
  held: "held",
  active: "approved",
  disabled: "neutral",
};

export function ToolStatusBadge({ status }: IToolStatusBadgeProps) {
  return (
    <Badge
      tone={STATUS_TONES[status]}
      label={STATUS_LABELS[status]}
      showDot={status === ToolStatuses.HELD}
    />
  );
}
