import { Badge, type BadgeTone } from "../../../shared/ui/badge.tsx";
import { STATUS_LABELS } from "../constants/upstream-statuses.ts";
import type { UpstreamStatus } from "../interfaces/upstreams.interfaces.ts";

export interface IUpstreamStatusBadgeProps {
  readonly status: UpstreamStatus;
}

const STATUS_TONES: Record<UpstreamStatus, BadgeTone> = {
  active: "approved",
  unreachable: "held",
  disabled: "neutral",
};

export function UpstreamStatusBadge({ status }: IUpstreamStatusBadgeProps) {
  return (
    <Badge
      tone={STATUS_TONES[status]}
      label={STATUS_LABELS[status]}
      showDot={status !== "disabled"}
    />
  );
}
