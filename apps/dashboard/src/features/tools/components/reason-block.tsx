import { IconAlert } from "../../../shared/ui/icons/alert.tsx";
import type { ReasonCopy } from "../messages/review.messages.ts";

export interface ReasonBlockProps {
  readonly reason: ReasonCopy;
}

export function ReasonBlock({ reason }: ReasonBlockProps) {
  return (
    <div className="flex w-full items-start gap-8 rounded-md bg-status-held-bg p-12">
      <IconAlert size={16} className="shrink-0 text-status-held" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-small-medium text-status-held">{reason.title}</p>
        <p className="text-small text-text-secondary">{reason.message}</p>
      </div>
    </div>
  );
}
