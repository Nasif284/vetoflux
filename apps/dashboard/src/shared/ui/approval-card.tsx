import { IconCheck } from "./icons/check.tsx";
import { IconClock } from "./icons/clock.tsx";
import { IconX } from "./icons/x.tsx";

export interface IApprovalCardProps {
  readonly title: string;
  readonly subtitle: string;
  readonly countdown: string;
  readonly countdownLabel: string;
}

export function ApprovalCard({
  title,
  subtitle,
  countdown,
  countdownLabel,
}: IApprovalCardProps) {
  return (
    <div className="w-full max-w-[520px] overflow-hidden rounded-lg border border-border-default bg-bg-raised">
      <div className="flex items-center justify-between gap-12 px-16 py-12">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="truncate text-body-medium text-text-primary">{title}</p>
          <p className="truncate text-small text-text-secondary">{subtitle}</p>
        </div>
        <div className="inline-flex shrink-0 items-center gap-6 rounded-sm bg-status-held-bg px-8 py-2">
          <span className="text-status-held">
            <IconClock size={14} />
          </span>
          <span className="font-mono text-mono-small text-status-held">{countdown}</span>
          <span className="text-small text-text-secondary">{countdownLabel}</span>
        </div>
      </div>
      <div className="flex items-center gap-8 border-t border-border-default bg-bg-subtle px-16 py-12">
        <span className="inline-flex h-control-sm items-center gap-6 rounded-md bg-action-primary px-8 py-4 text-small-medium text-action-on-primary">
          <IconCheck size={14} />
          <span>Approve</span>
        </span>
        <span className="inline-flex h-control-sm items-center gap-6 rounded-md border border-border-strong bg-bg-raised px-8 py-4 text-small-medium text-text-primary">
          <IconX size={14} />
          <span>Reject</span>
        </span>
        <span className="ml-auto inline-flex h-control-sm items-center px-8 py-4 text-small-medium text-text-primary">
          View details
        </span>
      </div>
    </div>
  );
}
