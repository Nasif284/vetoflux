import { formatDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { IconBan } from "../../../shared/ui/icons/ban.tsx";
import { ToolStatuses } from "../constants/tool-statuses.ts";
import type { IToolSummary } from "../interfaces/tools.interfaces.ts";
import type { IDecisionLabels } from "../lib/review-state.ts";
import { ToolStatusBadge } from "./tool-status-badge.tsx";

export interface IToolHeaderProps {
  readonly tool: IToolSummary;
  readonly upstreamName: string;
  readonly canManage: boolean;
  readonly decisions: IDecisionLabels;
  /** Why Approve is disabled; null when it is not. */
  readonly approveBlock: string | null;
  readonly canReject: boolean;
  readonly isApproving: boolean;
  readonly isTurningOn: boolean;
  readonly onApprove: () => void;
  readonly onReject: () => void;
  readonly onTurnOff: () => void;
  readonly onTurnOn: () => void;
}

export function ToolHeader({
  tool,
  upstreamName,
  canManage,
  decisions,
  approveBlock,
  canReject,
  isApproving,
  isTurningOn,
  onApprove,
  onReject,
  onTurnOff,
  onTurnOn,
}: IToolHeaderProps) {
  const isDisabled = tool.status === ToolStatuses.DISABLED;

  return (
    <div className="flex w-full items-end gap-16">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex items-center gap-8">
          <h1 className="text-heading-1 wrap-anywhere text-text-primary">{tool.name}</h1>
          <ToolStatusBadge status={tool.status} />
        </div>
        <p className="text-body text-text-secondary">
          {`${upstreamName} · first seen ${formatDate(tool.firstSeenAt)}`}
        </p>
      </div>
      {canManage ? (
        <div className="flex shrink-0 flex-col items-end gap-8">
          <div className="flex items-center gap-16">
            {isDisabled ? (
              <Button variant="ghost" loading={isTurningOn} onClick={onTurnOn}>
                Turn on for every agent
              </Button>
            ) : (
              <Button variant="ghost" icon={<IconBan size={16} />} onClick={onTurnOff}>
                Turn off for every agent
              </Button>
            )}
            {decisions.reject !== null ? (
              <Button variant="secondary" disabled={!canReject || isApproving} onClick={onReject}>
                {decisions.reject}
              </Button>
            ) : null}
            {decisions.approve !== null ? (
              <Button disabled={approveBlock !== null} loading={isApproving} onClick={onApprove}>
                {decisions.approve}
              </Button>
            ) : null}
          </div>
          {decisions.approve !== null && approveBlock !== null ? (
            <p className="text-small text-text-secondary">{approveBlock}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
