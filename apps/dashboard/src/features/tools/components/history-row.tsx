import { formatDateTime, formatShortDateTime } from "../../../shared/lib/format-date.ts";
import { Badge, type BadgeTone } from "../../../shared/ui/badge.tsx";
import type { FingerprintStatus, IToolVersion } from "../interfaces/tools.interfaces.ts";
import { versionLabel } from "../lib/review-state.ts";
import { reviewerName } from "../messages/review.messages.ts";

export interface IHistoryRowProps {
  readonly version: IToolVersion;
  /** `undefined` when the members could not be loaded. */
  readonly memberNames: ReadonlyMap<string, string> | undefined;
}

const STATUS_BADGES: Record<
  FingerprintStatus,
  { readonly tone: BadgeTone; readonly label: string }
> = {
  pending_review: { tone: "held", label: "Pending review" },
  approved: { tone: "approved", label: "Approved" },
  rejected: { tone: "blocked", label: "Rejected" },
};

export function HistoryRow({ version, memberNames }: IHistoryRowProps) {
  const { tone, label } = STATUS_BADGES[version.status];

  return (
    <li className="flex w-full items-start gap-8">
      <span className="font-mono text-mono text-text-primary">{versionLabel(version)}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="text-small text-text-primary">{formatDateTime(version.createdAt)}</span>
        {version.reviewedBy !== null ? (
          <span className="text-small text-text-tertiary">
            {[
              reviewerName(version.reviewedBy, memberNames),
              ...(version.reviewedAt !== null ? [formatShortDateTime(version.reviewedAt)] : []),
            ].join(" · ")}
          </span>
        ) : null}
      </div>
      <Badge tone={tone} label={label} showDot={false} />
      {version.isCurrent ? <Badge label="Current" showDot={false} /> : null}
    </li>
  );
}
